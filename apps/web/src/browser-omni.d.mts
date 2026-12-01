import type {ProjectFile} from './browser-sync.mjs';
export function importProjectFile(project:string,file:File,base:string|null,confirm?:(scan:unknown)=>Promise<boolean>,relative?:string):Promise<void>;
export function saveProjectFile(project:string,meta:ProjectFile):Promise<void>;
