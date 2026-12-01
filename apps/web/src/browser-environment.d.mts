import type {EnvironmentFields} from '../../../packages/core/environments.mjs';
export interface Snapshot {
 sources:string[];system:{platform?:string;arch?:string};node?:string;nodeFile?:string;config:Record<string,string>;
 dependencies:EnvironmentFields['dependencies'];scripts:string[];signals:string[];locks:EnvironmentFields['locks'];omitted:number;
}
interface Entry {id:string;at:string;snapshot:Snapshot}
interface Pair {at:string;left:string;right:string}
export interface Journal {records:Entry[];comparisons:Pair[]}
export function environmentView(p:string,c?:string):Promise<Journal>;
export function prepareEnvironment(files:File[],manual:{platform:string;arch:string;node:string},consent:boolean):Promise<Snapshot>;
export function saveSnapshot(p:string,c:string|undefined,s:Snapshot,confirmed:boolean):Promise<Journal>;
export function saveComparison(p:string,c:string|undefined,left:string,right:string):Promise<Journal>;
export function comparison(j:Journal,c:Pair):{severity:string;field:string;expected:string;observed:string;guidance:string}[];
export function guidance(s:Snapshot):string[];
export function exportReport(p:string,c?:string):Promise<unknown>;
