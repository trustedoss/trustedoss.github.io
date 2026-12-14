---
id: strategy
title: DevSecOps Adoption Strategy
sidebar_label: Adoption Strategy
description: Explains the concept of DevSecOps, why to shift left, a four-level maturity model, and the order in which to adopt each level.
sidebar_position: 2
---

# DevSecOps Adoption Strategy

## What is DevSecOps?

A culture and methodology that integrates development (Dev), security (Sec), and operations (Ops) to build security into the entire software development lifecycle. The core idea is to block threats early with automated checks from the moment code is written, rather than treating security as something to handle later.

---

## Shift Left: Why faster is better

:::info The cost of fixing a vulnerability can vary by orders of magnitude depending on when it is discovered.
:::

The earlier a vulnerability is found in the code-writing stage, the more the cost and time to fix it drop exponentially.

| When discovered               | Relative fix cost | Responsible               |
| ----------------------------- | ----------------- | ------------------------- |
| Writing code (IDE·pre-commit) | 1x                | The developer             |
| PR · code review (CI)         | 10x               | Developer · reviewer      |
| Staging · QA                  | 25x               | QA · DevOps               |
| After production deployment   | 100x              | All teams · security team |

The goal of DevSecOps is to shift as many checks as possible to the left (the code-writing stage).

---

## Maturity Model: Four Levels

This model grades DevSecOps maturity on four levels. The right-hand column shows which stage of the [AI Coding 5-Stage Strategy by Assurance Level](/en/ai-coding/strategy) each level corresponds to. Stage notation on this site follows the 5-stage strategy.

| Level   | Name         | Characteristics                          | Main tools              | Matching stage |
| ------- | ------------ | ---------------------------------------- | ----------------------- | -------------- |
| Level 1 | None         | Security checks manual or absent         | —                       | Stage 1        |
| Level 2 | Basic        | CI automation in key areas               | Gitleaks, grype         | Early Stage 3  |
| Level 3 | Systematized | Pipeline integration across all areas    | Semgrep, Trivy, Checkov | Full Stage 3   |
| Level 4 | Optimized    | Auto-remediation · continuous monitoring | Dependabot + AI         | Stages 4 and 5 |

For most teams, it is realistic to start at Level 2 and move to Level 3 over 6 to 12 months.

---

## The order that raises your level

:::tip Don't try to adopt everything at once
Stabilizing one area at a time before moving to the next is the sustainable way to avoid team fatigue.
:::

1. **Start immediately (1-2 weeks)**
   Begin with secret detection (Gitleaks) and basic SCA (grype). The setup is simple and the effect is immediate. This blocks secret leaks and critical vulnerabilities in the existing codebase.

2. **Strengthen code quality (1 month)**
   Add SAST (Semgrep). Choose a ruleset that matches the languages your team uses; initially emit warnings only, then switch to blocking builds after 2-4 weeks.

3. **Build and infrastructure security (2-3 months)**
   Add container security (Trivy) and IaC security (Checkov). This applies to teams that use container or cloud environments.

4. **Complete dynamic analysis and automation (3-6 months)**
   Add DAST (ZAP). After integrating all areas of the pipeline, establish a monitoring and auto-remediation system.

---

## Location in the pipeline

| Area               | pre-commit | PR/CI | Build | After deployment |
| ------------------ | ---------- | ----- | ----- | ---------------- |
| Secret Detection   | ✓          | ✓     | —     | —                |
| SAST               | —          | ✓     | —     | —                |
| SCA                | —          | ✓     | ✓     | ✓                |
| Container Security | —          | —     | ✓     | ✓                |
| IaC Security       | —          | ✓     | —     | —                |
| DAST               | —          | —     | —     | ✓                |

---

## Running remediation deadlines (SLA)

A remediation deadline (SLA) is how long a team has to fix a finding. An example of severity-based deadlines is in [SCA: Severity-Based SLA](./sca#severity-based-sla). A deadline holds only when a tool counts the days and sends notices. BomLens Portal counts the deadlines of security check findings as follows.

| Item                     | Behavior                                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Window                   | `SECURITY_FINDING_SLA_DAYS_<CHECK>_<SEVERITY>`; when unset, the check's default, then `VULN_SLA_DAYS_<SEVERITY>` |
| Secret detection default | 7, 7, 14 and 30 days for Critical, High, Medium and Low                                                          |
| Start                    | The first time a baseline upload reports the finding; for secrets, the first sighting                            |
| Deadline                 | Through the last day, in UTC                                                                                     |
| Reopened finding         | A Fixed finding that comes back keeps its original start, so it can be overdue at once                           |
| Exception pausing SLA    | The deadline moves later by the number of paused days                                                            |
| Overdue notice           | Daily at 03:05 UTC, one per project, to the members of the project's group                                       |

Only secret detection has a check default today. The settings are in [Remediation deadlines of findings](https://bomlens.github.io/bomlens-portal/docs/admin-guide/security-check-uploads#finding-sla) of the BomLens Portal administrator guide. To pause a deadline with an exception, see [SCA: Ignore files and BomLens Portal exceptions](./sca#ignore-files-and-bomlens-portal-exceptions).

---

## Self-study: agents by strategy stage

:::tip Automate each stage of the 5-stage strategy with a Claude Code agent
Running the agents below in order lets you actually implement
each stage of the AI Coding 5-stage strategy.
:::

**Prerequisite**: Clone the [Trusted OSS Agent repository](https://github.com/trustedoss/trustedoss-agents)

The stage numbers below are those of the [AI Coding 5-Stage Strategy by Assurance Level](/en/ai-coding/strategy). They connect to the maturity levels above through the "Matching stage" column.

| Stage                             | agent                | Command                                                  |
| --------------------------------- | -------------------- | -------------------------------------------------------- |
| Stage 2: Internalize the AI rules | ai-coding-setup      | `cd agents/en/ai-coding-setup && claude`                 |
| Stage 3: CI/CD pipeline           | devsecops-setup      | `cd agents/en/devsecops-setup && claude`                 |
| Stage 4: PR auto-comment          | level2-pr-comment    | `cd agents/en/level2-automation/pr-comment && claude`    |
| Stage 5: Continuous monitoring    | level2-issue-tracker | `cd agents/en/level2-automation/issue-tracker && claude` |

---

## Next steps

- To start immediately: [Secret Detection](./secret-detection), [SCA](./sca)
- From code security: [SAST](./sast)
- Entire pipeline design: [Pipeline design](./pipeline-design)
