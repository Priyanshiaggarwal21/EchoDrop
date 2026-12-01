interface BrowserTransfer {
 phase:string; bytes:number; sending:boolean; meta?:{id:string;name:string;size:number};
 offerProject(meta:{name:string;size:number;hash:string}):Promise<void>;offer(file:File):Promise<void>; consent():Promise<void>; save():Promise<void>;
 previewFile(projectId:string):Promise<File>; authorize():Promise<void>;
 pause():void; cancel():Promise<void>;
}
export function sessionCapacity():number;
export interface MemberGrant {checkpoints?:true;approvals?:true;files?:true;role:'viewer'|'editor';contexts:'all'|string[]}
interface SyncSession {fileNotice?:string;requestFile(meta:{name:string;size:number;hash:string}):Promise<void>;dest?:string;grant?:MemberGrant|null;phase:string; expected?:string; invite(grant?:MemberGrant):Promise<void>;consent():Promise<void>}
export class BrowserPair {
 scope:string;
 sync?:SyncSession;
 synchronization():Promise<SyncSession>;
 omni?: BrowserTransfer;
 transfer():Promise<BrowserTransfer>;
 constructor(update?:(phase:string)=>void);
 phase:string;
 reason?:string;
 host:boolean;
 code?:string;
 label?:string;
 localApproved?:boolean;
 peer?:{fingerprint:string};
 offer(projectId:string):Promise<string>;
 answer(text:string):Promise<string>;
 accept(text:string):Promise<void>;
 confirm(code:string):Promise<void>;
 requestProject():void;
 close(reason?:string):void;
}
