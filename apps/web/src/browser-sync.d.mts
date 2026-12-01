export interface SyncReport {
 members:{peer:string;removed:boolean;grant:import('./browser-pair.mjs').MemberGrant|null}[];
 sent:number;received:number;total:number;
 history:{peer:string;origin?:{actor:string;id:string};id:string;path:string;actor:string;seq:number;seen:number;value:unknown;decision:string|null}[];
 conflicts:{peer:string;id:string;path:string;local:unknown;remote:unknown;revision:string}[];
}
export function changes(projectId:string):Promise<SyncReport|null>;
export function resolve(projectId:string,id:string,revision:string,choice:'local'|'remote'):Promise<void>;

export function removeMember(local:string,peer:string):Promise<void>;

export interface ProjectFile {name:string;hash:string;size:number}
export function fileList(projectId:string):Promise<{path:string;head:ProjectFile;verified:ProjectFile[]}[]>;
