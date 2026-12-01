type Approval={body:[string,string,string,string[],string,string,{name:string;size:number;hash:string}[]];key:number[];signature:number[]};
export interface Baseline {recovered?:Approval;project:string;entries:Approval[];heads:string[];protectedId:string|null;opted:boolean}
export function baselineView(p:string):Promise<Baseline>;
export function approveBaseline(p:string,parents:string[],selection?:string):Promise<Baseline>;
export function protectBaseline(p:string,id:string|null):Promise<Baseline>;

export function readProtectedText(project:string,id:string,name:string):Promise<string>;
