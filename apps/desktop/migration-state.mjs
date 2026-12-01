import {validateOffer,acceptanceFor,signMigrationValue,verifyMigrationValue} from './host-migration.mjs';
import {digest} from './recovery-package.mjs';
import {validateProjectPatch,isProjectId} from '../../packages/core/projects.mjs';
const POLICY='migration-display-metadata-only/v1';
const exact=(v,keys)=>{if(!v||Object.keys(v).sort().join()!==keys.sort().join())throw Error('Invalid migration state fields.');};
const body=p=>({version:p.version,policy:p.policy,offer:p.offer,acceptance:p.acceptance,patch:p.patch});
export function validateMigrationStatePackage(p,now=Date.now(),live=true){
 exact(p,['version','policy','offer','acceptance','patch','signature']);
 const s=validateOffer(p.offer,now,live);if(p.version!==1||p.policy!==POLICY)throw Error('Unsupported state installation scope.');
 exact(p.patch,['name','description']);validateProjectPatch(p.patch);
 exact(p.acceptance,['acceptance','signature','authorityTransferred']);
 if(p.acceptance.authorityTransferred!==false||JSON.stringify(p.acceptance.acceptance)!==JSON.stringify(acceptanceFor(p.offer)))throw Error('State successor binding mismatch.');
 verifyMigrationValue('acceptance',p.acceptance.acceptance,p.acceptance.signature,p.offer.newCertificate,live);
 verifyMigrationValue('state-package',body(p),p.signature,p.offer.oldCertificate,live);return s;
}
export function createMigrationStatePackage(record,project,identity){
 const p={version:1,policy:POLICY,offer:structuredClone(record.offer),acceptance:structuredClone(record.acceptance),patch:{name:project.name,description:project.description??''}};
 validateProjectPatch(p.patch);return {...p,signature:signMigrationValue('state-package',p,identity.key)};
}
export function prepareMigrationInstallation(entry,p,project,auth,now){
 const s=validateMigrationStatePackage(p,now);
 if(!auth.local||auth.role!=='owner'||entry.localProjectId!==project.id||digest(entry.offer)!==digest(p.offer)||digest(entry.proof)!==digest(p.acceptance))throw Error('Accepted successor installation and local owner required.');
 const packageDigest=digest(body(p));if(entry.installation){if(entry.installation.packageDigest!==packageDigest)throw Error('State installation transaction rebound.');return structuredClone(entry.installation);}
 const request={id:s.id,projectId:project.id,snapshotId:s.id,principalId:auth.principalId,identityBinding:auth.identityBinding,authorityRevision:auth.authorityRevision,expectedDigest:digest(project),expiresAt:new Date(s.expiresAt).toISOString(),patch:structuredClone(p.patch)};
 return entry.installation={package:structuredClone(p),packageDigest,request,receipt:null};
}
export function validateMigrationInstallation(entry){
 const i=entry.installation;if(!i)return;
 exact(i,['package','packageDigest','request','receipt']);const s=validateMigrationStatePackage(i.package,Date.now(),false),r=i.request;
 exact(r,['id','projectId','snapshotId','principalId','identityBinding','authorityRevision','expectedDigest','expiresAt','patch']);
 if(i.packageDigest!==digest(body(i.package))||digest(entry.offer)!==digest(i.package.offer)||digest(entry.proof)!==digest(i.package.acceptance)||r.id!==s.id||r.snapshotId!==s.id||r.projectId!==entry.localProjectId||!isProjectId(r.principalId)||!['identityBinding','authorityRevision','expectedDigest'].every(k=>/^[a-f0-9]{64}$/.test(r[k]))||r.expiresAt!==new Date(s.expiresAt).toISOString()||digest(r.patch)!==digest(i.package.patch))throw Error('Migration installation binding corrupt.');
 if(i.receipt&&(i.receipt.id!==r.id||i.receipt.projectId!==r.projectId||i.receipt.principalId!==r.principalId||i.receipt.requestDigest!==digest(r)||!Number.isFinite(Date.parse(i.receipt.appliedAt))))throw Error('Migration installation receipt mismatch.');
}
