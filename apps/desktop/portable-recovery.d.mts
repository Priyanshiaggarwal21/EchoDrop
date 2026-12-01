export interface RecoveryLimits {maxFiles:number;maxBytes:number;maxFileBytes:number}
export const RECOVERY_LIMITS:Readonly<RecoveryLimits>;
export const RECOVERY_BOUNDS:Readonly<RecoveryLimits>;
export const PORTABLE_POLICY:'selected-content-copy/no-authority/v1';
export function recoveryLimits(value?:RecoveryLimits):RecoveryLimits;
export interface MetadataPreview {id:string;expiresAt:string;differences:{field:string;current:unknown;snapshot:unknown}[]}
export type PortableRecoveryAction='export'|'import'|'metadata-preview'|'metadata-apply';
export interface PortableExportResult {backupId:string;snapshotFile:string;keyFile:string;verified:true;authorityTransferred:false}
