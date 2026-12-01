export const LAB_KINDS:string[];
export const LAB_FIELDS:Record<string,Record<string,any>>;
export const LAB_PACKS:{title:string;conditions:string;steps:string[];expected:string}[];
export function labFields(kind:string,input:any):any;
export function labReadiness(records:any[],runs:any[],buildId:string,now?:number,authorityRevision?:string,artifacts?:any[]):any;
export function labMissions(records:any[],runs:any[],now?:number,authorityRevision?:string,artifacts?:any[]):any[];
export function labSelectTests(records:any[],runs:any[],changes?:any[]):any[];
export function labCoverageExchange(records:any[],members:any[],need?:any):any[];
export function redactLabText(value:string):string;

export function labRun(run:any):any;
export function validateLabView(view:any,target:any):any;

export function applyManualResult(run:any,kind:'run-step'|'run-finish',value:any,actorId:string,at:string):void;
