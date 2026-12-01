export const RISK_TEXT: Record<string,string>;
export const PROPOSED_ACTIONS: string[];

export type GuardianAdministrativeAction = 'guardian-admin-execute';
export interface GuardianAdministrativeOperation {id:string;planId:string;baseVersion:number}

export type GuardianDepartureAction='guardian-departure-execute';
export interface GuardianDepartureOperation {id:string;planId:string;baseVersion:number}
