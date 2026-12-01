export type Command = { id: string; title: string; group: string; area: string; projectId?: string; projectSection?: string; terms: string };
export function searchCommands(query: string, projects?: {id: string; name: string}[], activeProjectId?: string): Command[];
