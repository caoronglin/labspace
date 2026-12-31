export interface SshConnection {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: 'password' | 'private_key';
  createdAt: string;
  updatedAt: string;
}

export interface SshConnectionInput {
  name: string;
  host: string;
  port: number;
  username: string;
  authType: 'password' | 'private_key';
  password?: string;
  privateKey?: string;
  passphrase?: string;
}

export interface SshSession {
  id: string;
  connectionId: string;
  name: string;
  host: string;
  port: number;
  username: string;
  createdAt: number;
  lastActiveAt: number;
  websocketAttached: boolean;
}

export interface SshFileEntry {
  name: string;
  path: string;
  type: 'dir' | 'file' | 'link';
  size: number;
  mtime: number;
  mode: number;
}

export interface SshAuditEntry {
  id: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export type SlurmJob={id:string;name:string;state:string;elapsed:string;timeLimit:string;nodes:number|null;cpus:number|null;partition:string;exitCode:string;allocatedResources:string};
export type SlurmSnapshot={checkedAt:string;cached:boolean;nextRefreshSeconds:number;account?:string;queueStatus:string;accountingStatus:string;jobs:SlurmJob[];history:SlurmJob[];queueTruncated:boolean;historyTruncated:boolean;partial:boolean;message:string;historyStartDate?:string};
