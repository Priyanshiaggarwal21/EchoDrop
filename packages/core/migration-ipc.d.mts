import type {MigrationSecurityStages} from '../../apps/desktop/host-migration.mjs';
export function runMigrationStage<K extends keyof MigrationSecurityStages>(
 bridge:{run(projectId:string,action:string,value:unknown):Promise<unknown>},
 projectId:string,stage:K,value:MigrationSecurityStages[K][0]
):Promise<MigrationSecurityStages[K][1]>;
