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
} as const;
export type SkillIpcChannel = typeof SkillIpcChannel[keyof typeof SkillIpcChannel];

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
