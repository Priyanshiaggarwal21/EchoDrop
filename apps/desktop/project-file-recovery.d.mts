export interface ProtectedFile { path: string; size: number; sha256: string }
export interface FileSnapshot { verification?:null|{verifiedAt:number;expiresAt:number;sourceDigest:string;status:'VERIFIED'|'STALE';coverage:'selected-files-only';proof:'protected-decryption-and-live-hash-match';completeRecovery:false}; id: string; projectId: string; createdAt: string; files: ProtectedFile[]; coverage: 'selected-files-local-os-identity'; hasMetadata?:boolean; portable?:{backupId:string;sourceProjectId:string;createdAt:string}; exports?:{backupId:string;createdAt:string}[] }
export interface FileRestorePreview { directories?:string[]; id: string; snapshotId: string; expiresAt: number; files: {path: string; before: string|null; after: string; size: number}[] }
export interface FileRecoveryHistory { limits?:import('./portable-recovery.mjs').RecoveryLimits; bounds?:import('./portable-recovery.mjs').RecoveryLimits; metadataOperations?:{id:string;snapshotId:string;status:'prepared'|'expired'|'completed';appliedAt?:string;currentMatches?:boolean}[]; snapshots: FileSnapshot[]; operations: {id: string; snapshotId: string; status: 'prepared'|'applying'|'completed'|'rolled-back'; createdAt: string; finishedAt?: string;retainedDirectories?:string[]}[] }
export interface FileRecoveryService { verify(projectId:string,snapshotId:string):Promise<FileSnapshot>;
 exportPortable(projectId:string,snapshotId:string,snapshotDirectory:string,keyDirectory:string,confirm:(detail:unknown)=>Promise<boolean>):Promise<import('./portable-recovery.mjs').PortableExportResult>;
 importPortable(projectId:string,snapshotFile:string,keyFile:string,confirm:(detail:unknown)=>Promise<boolean>):Promise<FileSnapshot>;
 previewMetadata(projectId:string,snapshotId:string,fields:string[]):Promise<import('./portable-recovery.mjs').MetadataPreview>;
 applyMetadata(projectId:string,operationId:string,confirm:(detail:unknown)=>Promise<boolean>):Promise<unknown>;
 list(projectId:string):Promise<FileRecoveryHistory>;
 create(projectId:string,paths:string[],confirm:(selection:FileSnapshot,limitations:{path:string;limitations:string[]}[])=>Promise<boolean>,limits?:import('./portable-recovery.mjs').RecoveryLimits):Promise<FileSnapshot>;
 preview(projectId:string,snapshotId:string):Promise<FileRestorePreview>;
 apply(projectId:string,operationId:string,confirm:(review:unknown)=>Promise<boolean>):Promise<{id:string;status?:string;replayed:boolean;currentMatches:boolean}>;
 rollback(projectId:string,operationId:string,confirm:(review:unknown)=>Promise<boolean>):Promise<{id:string;status:string}>;
}
export function createProjectFileRecovery(root:string,options:{protection:{seal(value:string):string;open(value:string):string};withOwner:<T>(id:string,operation:(authority:{identityBinding:string;authorityRevision:string},project:{id:string;localRoot?:string})=>Promise<T>)=>Promise<T>;now?:()=>number;checkpoint?:(path:string)=>Promise<void>}):FileRecoveryService;
