export interface LabRecord {
 id:string;kind:string;status:string;createdAt:string;fixBuildId?:string;
 fields:{title:string;description:string;version:string;steps:string[];expected:string;preconditions:string;caseIds:string[];runId:string;buildId:string;severity:string};
 history:{action:string;at:string;status:string}[];
}
export interface ManualRun {
 id:string;buildId:string;scenarioId:string;environment:string;state:string;startedAt:string;finishedAt:string|null;localRecheckOf?:string;
 caseSnapshots:{id:string;title:string;steps:string[];expected:string}[];
 steps:{caseId:string;stepIndex:number;actual:string;state:string;at:string}[];
}
export interface LabView {
 revision:number;records:LabRecord[];runs:ManualRun[];
 artifacts:{id:string;runId:string;caseId:string;stepIndex:number;sha256:string;text:string}[];
}
export function labView(project:string,context?:string):Promise<LabView>;
export function labAction(project:string,context:string|undefined,revision:number,action:string,values:Record<string,unknown>):Promise<LabView>;
