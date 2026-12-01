import type {ProjectRegistryBridge} from '../../../packages/core/projects.mjs';
import type {Context} from '../../../packages/core/collaboration.mjs';
export const browserWorkspace:ProjectRegistryBridge & {
 exportBackup(secret:string,sink?:FileSystemWritableFileStream):Promise<Blob>;
 importBackup(file:Blob,secret:string):Promise<void>;
 contexts(id:string):Promise<Context[]>;
 saveContext(projectId:string,name:string,purpose:string,id?:string,expected?:string):Promise<Context>;
};
export function pairingPolicy(action:'list'):Promise<{id:string;revoked:boolean}[]>;
export function pairingPolicy(action:'revoke',fingerprint:string):Promise<void>;
