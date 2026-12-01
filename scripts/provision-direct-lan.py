"""Windows one-host LAN certificate job. Installation requires a user-scoped TSIG credential."""
import datetime as dt
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time

import certifi
import dns.message
import dns.query
import dns.rcode
import dns.tsigkeyring
import dns.update
import josepy
from acme import challenges, client, errors, messages
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as pem
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.verification import PolicyBuilder, Store

ROOT = Path(os.environ["LOCALAPPDATA"]) / "EchoDrop" / "Provisioning"
ZONE = "devpreview.dns.army"
NAMES = ["join." + ZONE, "preview." + ZONE]
DIRECTORY = "https://acme-v02.api.letsencrypt.org/directory"
AGREEMENT = "https://letsencrypt.org/documents/LE-SA-v1.8-July-06-2026.pdf"


def powershell(command, data=""):
    result = subprocess.run([str(Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"), "-NoProfile", "-NonInteractive", "-Command",
                             "$ErrorActionPreference='Stop';" + command],
                            env={k:v for k,v in os.environ.items() if k.upper() != "PSMODULEPATH"}, input=data, capture_output=True, text=True, timeout=20)
    if result.returncode:
        raise RuntimeError("Windows credential operation failed")
    return result.stdout.strip()


def seal(path, data):
    encrypted = powershell("ConvertFrom-SecureString (ConvertTo-SecureString ([Console]::In.ReadToEnd()) -AsPlainText -Force)", data)
    with tempfile.NamedTemporaryFile(dir=ROOT, delete=False, mode="w") as f:
        f.write(encrypted)
    os.replace(f.name, path)


def unseal(path):
    return powershell("$s=ConvertTo-SecureString ([Console]::In.ReadToEnd()); ([pscredential]::new('echo',$s)).GetNetworkCredential().Password", path.read_text())


def private_pem(key):
    return key.private_bytes(pem.Encoding.PEM, pem.PrivateFormat.PKCS8, pem.NoEncryption()).decode()


def validate(bundle):
    chain = x509.load_pem_x509_certificates(bundle["chain"].encode())
    leaf = chain[0]
    key = pem.load_pem_private_key(bundle["key"].encode(), None)
    if key.public_key() != leaf.public_key() or set(leaf.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(x509.DNSName)) != set(NAMES):
        raise ValueError("Unexpected leaf identity")
    roots = Store(x509.load_pem_x509_certificates(Path(certifi.where()).read_bytes()))
    for name in NAMES:
        PolicyBuilder().store(roots).build_server_verifier(x509.DNSName(name)).verify(leaf, chain[1:])
    return leaf


def run():
    bundle_path = ROOT / "direct-lan-cert.dpapi"
    if bundle_path.exists():
        current = json.loads(unseal(bundle_path))
        expiry = x509.load_pem_x509_certificate(current["chain"].encode().split(b"-----END CERTIFICATE-----")[0]+b"-----END CERTIFICATE-----").not_valid_after_utc
        if expiry > dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=30):
            validate(current)
            print("Existing validated certificate is current.")
            return
    c = json.loads(powershell("$c=Import-Clixml (Join-Path $env:LOCALAPPDATA 'EchoDrop\\Provisioning\\devpreview.dns.army.tsig.xml');@{name=$c.UserName;secret=$c.GetNetworkCredential().Password}|ConvertTo-Json -Compress"))
    keyring = dns.tsigkeyring.from_text({c["name"]: c["secret"]})
    server = socket.gethostbyname("ns1.dynv6.com")

    def txt(name, value, add):
        update = dns.update.Update(ZONE, keyring=keyring, keyalgorithm="hmac-sha256")
        if add:
            update.add(name + ".", 60, "TXT", value)
        else:
            update.delete(name + ".", "TXT", value)
        reply = dns.query.tcp(update, server, timeout=8)
        if not reply.had_tsig or reply.rcode():
            raise RuntimeError("DNS update refused: " + dns.rcode.to_text(reply.rcode()))

    account_path = ROOT / "direct-lan-account.dpapi"
    if not account_path.exists():
        seal(account_path, private_pem(rsa.generate_private_key(65537, 3072)))
    account = josepy.JWKRSA(key=pem.load_pem_private_key(unseal(account_path).encode(), None))
    net = client.ClientNetwork(account, timeout=20)
    directory = client.ClientV2.get_directory(DIRECTORY, net)
    if directory.meta.terms_of_service != AGREEMENT:
        raise RuntimeError("Subscriber agreement changed; approval required")
    api = client.ClientV2(directory, net)
    try:
        api.new_account(messages.NewRegistration.from_data(terms_of_service_agreed=True))
    except errors.ConflictError as e:
        net.account = messages.RegistrationResource(uri=e.location, body=messages.Registration())
    key = rsa.generate_private_key(65537, 3072)
    csr = (x509.CertificateSigningRequestBuilder().subject_name(x509.Name([]))
           .add_extension(x509.SubjectAlternativeName([x509.DNSName(n) for n in NAMES]), critical=True)
           .sign(key, hashes.SHA256()))
    order = api.new_order(csr.public_bytes(pem.Encoding.PEM))
    cleanup = []
    try:
        for auth in order.authorizations:
            name = auth.body.identifier.value
            if name not in NAMES or auth.body.wildcard:
                raise ValueError("Unexpected authorization")
            if auth.body.status == messages.STATUS_VALID:
                continue
            challenge = next(c for c in auth.body.challenges if isinstance(c.chall, challenges.DNS01))
            response, value = challenge.response_and_validation(account)
            label = challenge.chall.validation_domain_name(name)
            cleanup.append((label, value))
            txt(label, value, True)
            for i in range(30):
                answer = dns.query.tcp(dns.message.make_query(label, "TXT"), server, timeout=6)
                if any(rr.strings == (value.encode(),) for rrset in answer.answer for rr in rrset if rr.rdtype == 16):
                    break
                time.sleep(2)
            else:
                raise RuntimeError("Challenge publication not confirmed")
            api.answer_challenge(challenge, response)
        result = api.poll_and_finalize(order, deadline=dt.datetime.now()+dt.timedelta(minutes=3))
        bundle = {"key": private_pem(key), "chain": result.fullchain_pem}
        leaf = validate(bundle)
        seal(bundle_path, json.dumps(bundle))
        print("Public chain, both names and key verified. Expires", leaf.not_valid_after_utc)
    finally:
        for label, value in cleanup:
            txt(label, value, False)


if __name__ == "__main__":
    run()

