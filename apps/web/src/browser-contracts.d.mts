import type {ContractRecord} from '../../../packages/core/contracts.mjs';
export interface ContractScope {
 revision:number;records:ContractRecord[];
 comparisons:{id:string;left:string;right:string;status:string;findings:number;at:string}[];
 reports:{id:string;at:string;contractId:string;origin:string;method:string;route:string;state:string;status:number|null;reason:string}[];
}
export interface RequestReview {url:string;method:string;hasCredential:boolean}
type C=string|undefined;
export const reasons:Record<string,string>;
export function contractView(p:string,c:C):Promise<ContractScope>;
export function importContract(p:string,c:C,side:string,source:string,intentionId?:string):Promise<ContractScope>;
export function compareLocal(p:string,c:C,left:string,right:string):Promise<ContractScope>;
export function reviewRequest(p:string,c:C,input:{contractId:string;method:string;route:string;origin:string;fixture:string;scheme:string;credential:string}):Promise<RequestReview>;
export function executeRequest(p:string,c:C,review:RequestReview,confirmed:boolean,signal?:AbortSignal):Promise<ContractScope>;
