const fs = require('node:fs/promises');
const path = require('node:path');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {lookup} = require('node:dns/promises');
const {networkInterfaces} = require('node:os');

exports.loadManagedLan = async function(directory, {address} = {}) {
  let settings;
  try {
    settings = JSON.parse(await fs.readFile(path.join(directory, 'managed-lan.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const {validateEnrollmentTLS} = await import('./browser-enrollment-https.mjs');
  const {validateLiveDeployment} = await import('./live-share.mjs');
  if(address) (await import('./nearby-address.mjs')).nearbyAddress(address);
  const addresses = address ? [address,address] : await Promise.all([settings.join,settings.preview].map(async origin => {
    const records = await lookup(new URL(origin).hostname,{all:true,family:4});
    if(records.length !== 1) throw Error('Expected one LAN address per hostname.');
    return records[0].address;
  }));
  const ip = addresses[0];
  if(ip !== addresses[1] || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) ||
     !Object.values(networkInterfaces()).flat().some(n=>n?.address===ip && !n.internal)) {
    throw Error('Trusted LAN names must resolve to the same private address on this host.');
  }
  const env = {...process.env};
  for(const k of Object.keys(env)) if(k.toUpperCase()==='PSMODULEPATH') delete env[k];
  const command = "$ErrorActionPreference='Stop';$s=ConvertTo-SecureString (Get-Content -Raw -LiteralPath (Join-Path $env:LOCALAPPDATA 'EchoDrop/Provisioning/direct-lan-cert.dpapi'));[Console]::Write(([pscredential]::new('echo',$s)).GetNetworkCredential().Password)";
  let bundle;
  try {
    const result = await promisify(execFile)(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',command],{env,windowsHide:true,timeout:10000,maxBuffer:131072});
    bundle = JSON.parse(result.stdout);
  } catch { throw Error('Windows-protected LAN certificate unavailable.'); }
  const configuration = {origin:settings.join, certificate:bundle.chain, key:bundle.key, bindAddress:ip};
  validateEnrollmentTLS(configuration);
  return {configuration, deployment:validateLiveDeployment({directOrigin:settings.preview},configuration)};
};
