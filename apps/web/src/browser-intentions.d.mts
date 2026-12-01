import type {Intention} from '../../../packages/core/intentions.mjs';
export type Fields=Pick<Intention,'description'|'paths'|'modules'|'hours'>;
export interface Operation {id:string;recordId:string;baseVersion:number;kind:'create'|'revise'|'resolve'|'cancel'|'coordinate';text?:string;fields?:Fields}
export interface IntentView {records:Intention[];history:{actor:string|null;at:string;op:Omit<Operation,'kind'>&{kind:Operation['kind']|'expire'}}[]}
export function intentView(projectId:string,contextId?:string):Promise<IntentView>;
export function intentAction(projectId:string,contextId:string|undefined,action:Operation):Promise<IntentView>;
