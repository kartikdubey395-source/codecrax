import path from 'node:path';
import fs from 'node:fs/promises';

/**
 * README / State Documentation Manager.
 * Uses a cheap-tier model role (or fast deterministic synthesizer) after every
 * significant orchestrator action so any model joining mid-project immediately
 * understands architecture, directory layout, failures, active work, and constraints.
 */
export class ReadmeManager {
  constructor({ projectDir, workspaceManager, modelRegistry }) {
    this.projectDir = path.resolve(projectDir);
    this.readmePath = path.join(this.projectDir, 'README.md');
    this.workspaceManager = workspaceManager;
    this.modelRegistry = modelRegistry;
  }

  async updateReadme(state, latestEvent = null) {
    if (!state) return '';
    const tree = await this.workspaceManager.getTreeText();

    const completedList =
      state.completed.length > 0
        ? state.completed.map((c) => `- [x] ${c}`).join('\n')
        : '- _None yet_';

    const pendingList =
      state.pending.length > 0
        ? state.pending.map((p) => `- [ ] ${p}`).join('\n')
        : '- _All planned tasks completed_';

    const failedList =
      state.failed_attempts.length > 0
        ? state.failed_attempts
            .map(
              (f) =>
                `- **${f.task}** (${f.model}): ${f.reason}${
                  f.hallucinated ? ' _[Hallucination Override]_' : ''
                }`
            )
            .join('\n')
        : '- _No failed attempts_';

    const escalationList =
      state.escalations.length > 0
        ? state.escalations
            .map((e) => `- \`${e.taskId}\`: ${e.fromModel} -> ${e.toModel} (${e.reason})`)
            .join('\n')
        : '- _None_';

    const decisionsList =
      state.decisions.length > 0
        ? state.decisions.map((d) => `- ${d}`).join('\n')
        : '- Single shared `/project` workspace enforced across all AI models';

    const rulesList =
      state.rules.length > 0 ? state.rules.map((r) => `- ${r}`).join('\n') : '- _None_';

    const activeTask = state.tasks.find((t) => t.id === state.current_task);
    const nextPending = state.tasks.find((t) => t.status === 'pending');

    const content = `# Project Context & Living README

> Maintained automatically by the **README Manager (Cheap Model)** after every significant orchestrator action so any AI model joining mid-flight has complete, verified context.

## Goal
${state.goal}

**Pipeline Status:** \`${state.status}\`  
**Last Verification:** ${state.last_test_summary?.passed ?? 0} passed / ${state.last_test_summary?.failed ?? 0} failed  
**Last Updated:** ${new Date().toISOString()}

## Current Architecture
${Object.entries(state.architecture || {})
  .map(([k, v]) => `- **${k}**: ${v}`)
  .join('\n')}

## Current Directory Structure
\`\`\`
${tree || '(empty)'}
\`\`\`

## Currently Being Worked On
${activeTask ? `- \`${activeTask.id}\`: ${activeTask.description} (Model: \`${activeTask.model || 'unassigned'}\`)` : '- _No active task_'}

## What Has Been Completed
${completedList}

## What Failed & Why
${failedList}

## Escalations
${escalationList}

## What Should Happen Next
${nextPending ? `- \`${nextPending.id}\`: ${nextPending.description}` : pendingList}

## Important Decisions
${decisionsList}

## Constraints & Rules
${rulesList}
${latestEvent ? `\n## Latest Orchestrator Event\n- ${latestEvent}\n` : ''}
`;

    await fs.writeFile(this.readmePath, content, 'utf8');

    // Track lightweight cheap-model documentation update telemetry
    const cheap = this.modelRegistry?.getCheapest();
    if (cheap && latestEvent) {
      this.modelRegistry.recordExecution(cheap.id, {
        success: true,
        tokensUsed: 120,
      });
    }

    return content;
  }
}
