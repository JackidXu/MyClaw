/**
 * Why OpenClaw will not auto-load a skill from its SKILL.md. Its loader skips
 * a skill whose frontmatter cannot be parsed or has no description, so the
 * skills manager flags these instead of showing them as working.
 */
export const SkillLoadIssue = {
  InvalidFrontmatter: 'invalid_frontmatter',
  MissingDescription: 'missing_description',
} as const;
export type SkillLoadIssue = typeof SkillLoadIssue[keyof typeof SkillLoadIssue];

export const SkillIpcChannel = {
  ExportCustom: 'skills:exportCustom',
  ImportCustomInspect: 'skills:importCustomInspect',
  ImportCustomCommit: 'skills:importCustomCommit',
  EvolveFromMessage: 'skills:evolveFromMessage',
} as const;
export type SkillIpcChannel = typeof SkillIpcChannel[keyof typeof SkillIpcChannel];

export const SkillEvolveStatus = {
  Success: 'success',
  BlockedBySecurity: 'blocked_by_security',
  EmptyTurn: 'empty_turn',
  Failed: 'failed',
} as const;
export type SkillEvolveStatus = typeof SkillEvolveStatus[keyof typeof SkillEvolveStatus];

export const SkillEvolveErrorCode = {
  InvalidRequest: 'invalid_request',
  RuntimeUnavailable: 'runtime_unavailable',
  HistoryUnavailable: 'history_unavailable',
  EmptyModelResponse: 'empty_model_response',
  InvalidJson: 'invalid_json',
  InvalidFormat: 'invalid_format',
  MissingFields: 'missing_fields',
  InvalidFrontmatter: 'invalid_frontmatter',
} as const;
export type SkillEvolveErrorCode = typeof SkillEvolveErrorCode[keyof typeof SkillEvolveErrorCode];

export const ImportConflictStrategy = {
  Overwrite: 'overwrite',
  Copy: 'copy',
  Skip: 'skip',
} as const;
export type ImportConflictStrategy = typeof ImportConflictStrategy[keyof typeof ImportConflictStrategy];

export const ResourceArchiveKind = {
  Expert: 'expert',
  Skill: 'skill',
} as const;
export type ResourceArchiveKind = typeof ResourceArchiveKind[keyof typeof ResourceArchiveKind];
