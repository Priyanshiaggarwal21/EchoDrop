export function inventoryPresentation(view: any, target: any, now?: number): {view:any; observations:{observation:any;state:string;supported:boolean;canVerify:boolean;canVerifyHistorical:boolean}[]};
export function settlementOperation(view:any,target:any,observationId:string,id:string,now?:number,historical?:boolean): Record<string,string>;
