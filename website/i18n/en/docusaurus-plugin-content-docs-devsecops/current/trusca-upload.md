---
id: trusca-upload
title: Upload scan results to BomLens Portal (optional)
sidebar_label: Upload to BomLens Portal
description: GitHub Actions and GitLab CI setup that sends secret detection, SAST, SCA, container, IaC and DAST results to BomLens Portal as SARIF.
sidebar_position: 9.5
---

# Upload scan results to BomLens Portal (optional)

:::note
The sample jobs below have not yet been run end to end on a real GitHub or GitLab runner. Check them on a test repository first.
:::

[BomLens Portal](https://github.com/bomlens/bomlens-portal) is an open source portal that records the results of six security checks run in your CI. This page sets up the checks to write SARIF (Static Analysis Results Interchange Format) 2.1.0 files and upload them to BomLens Portal 0.25.0 or later.

If you do not use BomLens Portal, skip this page. The workflows in [Pipeline Design](./pipeline-design) stay as they are, and the files below are **a separate, upload-only addition**. Your existing gates keep blocking builds, and the jobs below do not run unless `TRUSTEDOSS_API_URL` is set.

## Why the upload runs its own scans

Gating scans use severity filters and exception files (`.grype.yaml`, `.trivyignore` and so on). Uploading that output could make a finding look resolved just because an exception was added. The upload scans therefore work like this.

- They use no severity filter, and do not apply the repository's exception files (`.grype.yaml`, `.trivyignore`, `.gitleaksignore`, `.semgrepignore`, `.checkov.yaml`). Semgrep `nosemgrep` and Checkov skip comments stay, because they are recorded as suppressions in the result.
- Each tool's own default exclusions remain. For example, without a `.semgrepignore`, Semgrep 1.187.0 does not scan `test/`, `tests/`, `testsuite/`, `*_test.go`, `build/`, `dist/`, `vendor/`, `node_modules/`, `*.min.js` and a few others. Do not read an upload as a scan of the whole repository.
- Tool versions are pinned. When a version changes, a result that disappears cannot be told apart from a fixed one.
- With the setup below, scan jobs receive no API key. Only the upload job uses one.
- They add CI time.

Exceptions kept in a tool's configuration file, such as an allowlist in `.gitleaks.toml`, still apply to the upload scans. Do not designate a baseline key for a check that has such settings.

## Settings

| Name                          | Value                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| `TRUSTEDOSS_API_URL`          | Address of your BomLens Portal server (`https`)                                             |
| `TRUSTEDOSS_PROJECT_ID`       | Project UUID, shown on the project's DevSecOps tab                                          |
| `TRUSTEDOSS_API_KEY`          | A read-write API key, used by PR and MR runs                                                |
| `TRUSTEDOSS_BASELINE_API_KEY` | The key whose uploads count as evidence of resolution. Only default branch runs may read it |

A Group Admin designates the baseline key for each check on the DevSecOps tab. A service account key is recommended.

Anyone with push access to the repository can change the CI that runs on pull or merge requests and read `TRUSTEDOSS_API_KEY`. Use a key scoped to this one project (`project` scope).

## GitHub Actions

1. Create the environment `trusca-upload` with the secret `TRUSTEDOSS_API_KEY`.
2. Create the environment `trusca-baseline`, limit its deployment branches to the default branch, and add the secret `TRUSTEDOSS_BASELINE_API_KEY`. Keep this secret out of the repository secrets.
3. Add the file below.
4. Add the repository variables `TRUSTEDOSS_API_URL` and `TRUSTEDOSS_PROJECT_ID`.

If your default branch is not `main`, change the `push` branch. Pull requests from forks get no secrets, so nothing is uploaded for them. If your plan has no environments, do not designate a baseline key.

```yaml
# .github/workflows/trusca-sarif.yml
# Upload-only workflow. It never blocks a build.

name: BomLens Portal SARIF Upload

on:
  pull_request:
    branches: [main, develop]
  push:
    branches: [main]
  # schedule:
  #   - cron: '0 3 * * 1'

# One run per ref, so default branch results arrive in push order.
concurrency:
  group: trusca-baseline-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: false

permissions:
  contents: read

jobs:
  # Scan jobs get no API key.
  scan-source:
    if: vars.TRUSTEDOSS_API_URL != ''
    runs-on: ubuntu-24.04
    continue-on-error: true
    strategy:
      fail-fast: false
      matrix:
        check: [secret_detection, sast, sca, container, iac]
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0 # secret detection reads the full history
          persist-credentials: false

      # Recreate the result folder, so a committed file is never uploaded.
      # Ignore files are removed from this job's checkout only.
      - name: Prepare
        run: |
          rm -rf trustedoss-sarif && mkdir trustedoss-sarif
          rm -f .gitleaksignore .checkov.yaml .checkov.yml
          find . -name .semgrepignore -not -path './.git/*' -delete

      - name: Secret detection
        if: matrix.check == 'secret_detection'
        env:
          BASE_SHA: ${{ github.event.pull_request.base.sha }}
          HEAD_SHA: ${{ github.event.pull_request.head.sha }}
        run: |
          docker run --rm -v "$PWD:/src" -w /src ghcr.io/gitleaks/gitleaks:v8.30.1 \
            git . --log-opts="${BASE_SHA:+$BASE_SHA..}${HEAD_SHA:-HEAD}" --redact \
            --ignore-gitleaks-allow --exit-code 0 \
            --report-format sarif --report-path trustedoss-sarif/secret_detection.sarif

      - name: SAST
        if: matrix.check == 'sast'
        run: |
          docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.187.0 \
            semgrep scan --config p/owasp-top-ten --config p/security-audit \
            --sarif --output trustedoss-sarif/sast.sarif

      - name: SCA
        if: matrix.check == 'sca'
        run: |
          work="$(mktemp -d)"
          docker run --rm -v "$PWD:/src:ro" -v "$work:/work" anchore/syft:v1.57.2 \
            dir:/src -o cyclonedx-json=/work/sbom.cdx.json
          # The repository is not mounted, so .grype.yaml is not read.
          docker run --rm -v "$work:/work" -w /work anchore/grype:v0.121.0 \
            sbom:/work/sbom.cdx.json --by-cve -o sarif=/work/sca.sarif
          cp "$work/sca.sarif" trustedoss-sarif/sca.sarif

      - name: Container
        if: matrix.check == 'container'
        run: |
          work="$(mktemp -d)"
          docker build -t myapp:scan .
          docker save -o "$work/image.tar" myapp:scan
          # The repository is not mounted, so .trivyignore is not read.
          docker run --rm -v "$work:/work" -w /work aquasec/trivy:0.76.2 \
            image --input /work/image.tar --format json -o /work/trivy.json
          docker run --rm -v "$work:/work" -w /work aquasec/trivy:0.76.2 \
            convert --format sarif -o /work/container.sarif /work/trivy.json
          cp "$work/container.sarif" trustedoss-sarif/container.sarif

      - name: IaC
        if: matrix.check == 'iac'
        run: |
          work="$(mktemp -d)"
          docker run --rm -v "$PWD:/src:ro" -v "$work:/work" bridgecrew/checkov:3.4.11 \
            -d /src --framework terraform kubernetes dockerfile \
            --soft-fail -o sarif --output-file-path /work
          cp "$work/results_sarif.sarif" trustedoss-sarif/iac.sarif

      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: trusca-sarif-${{ matrix.check }}
          path: trustedoss-sarif/

  scan-dast:
    # DAST does not run on pull requests.
    if: vars.TRUSTEDOSS_API_URL != '' && github.event_name != 'pull_request'
    runs-on: ubuntu-24.04
    continue-on-error: true
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Start application
        run: |
          docker compose up -d
          sleep 15
      - name: DAST
        run: |
          rm -rf trustedoss-sarif && mkdir trustedoss-sarif
          work="$(mktemp -d)" && chmod 777 "$work"
          cat > "$work/plan.yaml" <<'PLAN'
          env:
            contexts:
              - name: app
                urls:
                  - http://localhost:8080
            parameters:
              failOnError: true
          jobs:
            - type: spider
              parameters:
                maxDuration: 1
            - type: passiveScan-wait
              parameters:
                maxDuration: 5
            - type: report
              parameters:
                template: sarif-json
                reportDir: /zap/wrk
                reportFile: dast.sarif
          PLAN
          docker run --rm --network host -v "$work:/zap/wrk" \
            ghcr.io/zaproxy/zaproxy:2.17.0@sha256:9624669db72f54d86c4b46a7064518bd9bf79d8c61a4c31befa9923489f328af \
            zap.sh -cmd -autorun /zap/wrk/plan.yaml
          # ZAP appends .json to the file name.
          cp "$work/dast.sarif.json" trustedoss-sarif/dast.sarif
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: trusca-sarif-dast
          path: trustedoss-sarif/dast.sarif

  # Only this job, which checks nothing out, uses the keys.
  upload:
    needs: [scan-source, scan-dast]
    if: always() && vars.TRUSTEDOSS_API_URL != ''
    runs-on: ubuntu-24.04
    continue-on-error: true
    # Only default branch runs use the environment holding the baseline key.
    environment: ${{ (github.event_name == 'push' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && github.ref == format('refs/heads/{0}', github.event.repository.default_branch || 'main') && 'trusca-baseline' || 'trusca-upload' }}
    permissions:
      actions: read # creation time of the workflow run
    steps:
      - run: rm -rf trustedoss-sarif
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          pattern: trusca-sarif-*
          merge-multiple: true
          path: trustedoss-sarif
      - name: Upload SARIF to BomLens Portal
        env:
          TRUSTEDOSS_API_URL: ${{ vars.TRUSTEDOSS_API_URL }}
          TRUSTEDOSS_PROJECT_ID: ${{ vars.TRUSTEDOSS_PROJECT_ID }}
          TRUSTEDOSS_API_KEY: ${{ secrets.TRUSTEDOSS_API_KEY }}
          TRUSTEDOSS_BASELINE_API_KEY: ${{ secrets.TRUSTEDOSS_BASELINE_API_KEY }}
          TRUSTEDOSS_BASELINE_JOB: ${{ (github.event_name == 'push' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && github.ref == format('refs/heads/{0}', github.event.repository.default_branch || 'main') }}
          TRUSTEDOSS_PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}
          GH_TOKEN: ${{ github.token }}
          # Upload script from BomLens Portal v0.25.0
          SCRIPT_URL: https://raw.githubusercontent.com/bomlens/bomlens-portal/729e98bfb45b2714dfcd010141a96089064e6f89/templates/sarif-upload.sh
          SCRIPT_SHA256: d67763c1c8d1f26fe05bfd4c534a8a08677933474e9b3172ad4a21964ecd94cd
        run: |
          case "$GITHUB_EVENT_NAME" in
            pull_request | push | schedule) TRUSTEDOSS_TRIGGER="$GITHUB_EVENT_NAME" ;;
            workflow_dispatch) TRUSTEDOSS_TRIGGER=manual ;;
            *) TRUSTEDOSS_TRIGGER=other ;;
          esac
          TRUSTEDOSS_EXECUTED_AT="$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" --jq .created_at 2>/dev/null)" || TRUSTEDOSS_EXECUTED_AT=""
          export TRUSTEDOSS_TRIGGER TRUSTEDOSS_EXECUTED_AT
          export TRUSTEDOSS_COMMIT_SHA="${TRUSTEDOSS_PR_HEAD_SHA:-$GITHUB_SHA}"
          export TRUSTEDOSS_UPLOAD_REF="$GITHUB_REF"
          export TRUSTEDOSS_UPLOAD_RUN="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
          export TRUSTEDOSS_CI_RUN_URL="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
          curl -sSfL -o "$RUNNER_TEMP/sarif-upload.sh" "$SCRIPT_URL"
          echo "$SCRIPT_SHA256  $RUNNER_TEMP/sarif-upload.sh" | sha256sum -c -
          sh "$RUNNER_TEMP/sarif-upload.sh"
```

## GitLab CI

1. Register the four values under **Settings > CI/CD > Variables**. Leave the environment scope of `TRUSTEDOSS_API_URL` and `TRUSTEDOSS_PROJECT_ID` at all (`*`). The two keys need the environment scopes below. Without a scope, every job in the pipeline receives them.
   - `TRUSTEDOSS_API_KEY`: environment scope `trusca-upload`, **Masked**. If MR pipelines run on unprotected branches, do not mark it Protected.
   - `TRUSTEDOSS_BASELINE_API_KEY`: environment scope `trusca-baseline`, **Protected** and **Masked**. Protect the default branch.
   - `STAGING_URL`: the address of the deployed environment DAST scans (e.g. `https://staging.example.com`). Leave its environment scope at all (`*`). It is the same variable the `dast` job in [Pipeline Design](./pipeline-design) uses.
2. With the `.gitlab-ci.yml` from [Pipeline Design](./pipeline-design#gitlab-ci-integration-pipeline), add the file below. It uses the `stages` and the `dast` job of that file.

The upload jobs need GitLab Runner 17.3 or later. The file below declares `environment` on the two upload jobs only. If the remote `include` cannot be fetched, GitLab creates no pipeline at all, including your existing gates.

```yaml
# .gitlab/trusca-sarif.yml
# Load this file by adding these two lines at the top of .gitlab-ci.yml.
#   include:
#     - local: .gitlab/trusca-sarif.yml

include:
  # Upload job definitions from BomLens Portal v0.25.0
  - remote: 'https://raw.githubusercontent.com/bomlens/bomlens-portal/729e98bfb45b2714dfcd010141a96089064e6f89/templates/gitlab-ci.yml'

# Scan jobs only produce results to upload. They never block a build.
.trusca-scan:
  stage: code-scan
  needs: [] # upload results even when an earlier gate fails
  allow_failure: true
  variables:
    GIT_DEPTH: 0
  before_script:
    # Recreate the result folder, so a committed file is never uploaded.
    - rm -rf trustedoss-sarif && mkdir trustedoss-sarif
    - rm -f .gitleaksignore .checkov.yaml .checkov.yml
    - find . -name .semgrepignore -not -path './.git/*' -delete
  script: [] # Each job defines its own
  artifacts:
    paths: [trustedoss-sarif/]
  rules:
    - if: $TRUSTEDOSS_API_URL == null || $TRUSTEDOSS_API_URL == ""
      when: never
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

trusca-scan-secret:
  extends: .trusca-scan
  image:
    name: ghcr.io/gitleaks/gitleaks:v8.30.1
    entrypoint: ['']
  script:
    - gitleaks git .
      --log-opts="${CI_MERGE_REQUEST_DIFF_BASE_SHA:+$CI_MERGE_REQUEST_DIFF_BASE_SHA..}${CI_MERGE_REQUEST_SOURCE_BRANCH_SHA:-HEAD}"
      --redact --ignore-gitleaks-allow --exit-code 0
      --report-format sarif --report-path trustedoss-sarif/secret_detection.sarif

trusca-scan-sast:
  extends: .trusca-scan
  image: semgrep/semgrep:1.187.0
  script:
    - semgrep scan --config p/owasp-top-ten --config p/security-audit
      --sarif --output trustedoss-sarif/sast.sarif

trusca-scan-sca:
  extends: .trusca-scan
  image: ubuntu:22.04
  script:
    - apt-get update -qq && apt-get install -y -qq curl ca-certificates
    - curl -sSfL https://get.anchore.io/syft | sh -s -- -b /usr/local/bin v1.57.2
    - curl -sSfL https://get.anchore.io/grype | sh -s -- -b /usr/local/bin v0.121.0
    # Run outside the repository so settings such as .syft.yaml are not loaded.
    - cd /tmp && syft dir:"$CI_PROJECT_DIR" -o cyclonedx-json=/tmp/sbom.cdx.json
    # Run outside the repository so .grype.yaml is not read.
    - cd /tmp && grype sbom:/tmp/sbom.cdx.json --by-cve
      -o sarif="$CI_PROJECT_DIR/trustedoss-sarif/sca.sarif"

trusca-scan-container:
  extends: .trusca-scan
  stage: build-scan
  image: docker:27
  services:
    - docker:27-dind
  variables:
    DOCKER_TLS_CERTDIR: '/certs'
  script:
    - apk add --no-cache curl
    - curl -sSfL https://raw.githubusercontent.com/aquasecurity/trivy/v0.76.2/contrib/install.sh
      | sh -s -- -b /usr/local/bin v0.76.2
    - docker build -t myapp:scan .
    - mkdir -p /tmp/work && docker save -o /tmp/work/image.tar myapp:scan
    # Run outside the repository so .trivyignore is not read.
    - cd /tmp/work && trivy image --input /tmp/work/image.tar --format json -o trivy.json
    - trivy convert --format sarif
      -o "$CI_PROJECT_DIR/trustedoss-sarif/container.sarif" trivy.json

trusca-scan-iac:
  extends: .trusca-scan
  image:
    name: bridgecrew/checkov:3.4.11
    entrypoint: ['']
  script:
    - checkov -d . --framework terraform kubernetes dockerfile
      --soft-fail -o sarif --output-file-path /tmp/checkov
    - cp /tmp/checkov/results_sarif.sarif trustedoss-sarif/iac.sarif

trusca-scan-dast:
  extends: .trusca-scan
  stage: dast-test
  needs:
    - job: dast # run after the deployed environment check
      artifacts: false
      optional: true
  image:
    name: ghcr.io/zaproxy/zaproxy:2.17.0@sha256:9624669db72f54d86c4b46a7064518bd9bf79d8c61a4c31befa9923489f328af
    entrypoint: ['']
  script:
    - |
      cat > /tmp/plan.yaml <<PLAN
      env:
        contexts:
          - name: app
            urls:
              - $STAGING_URL
        parameters:
          failOnError: true
      jobs:
        - type: spider
          parameters:
            maxDuration: 1
        - type: passiveScan-wait
          parameters:
            maxDuration: 5
        - type: report
          parameters:
            template: sarif-json
            reportDir: /tmp
            reportFile: dast.sarif
      PLAN
    - zap.sh -cmd -autorun /tmp/plan.yaml
    # ZAP appends .json to the file name.
    - cp /tmp/dast.sarif.json trustedoss-sarif/dast.sarif
  rules:
    - if: $TRUSTEDOSS_API_URL == null || $TRUSTEDOSS_API_URL == ""
      when: never
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

# Merge requests: the ordinary upload key
trusca-sarif:
  extends: .trustedoss-sarif
  environment:
    name: trusca-upload
    action: access
  rules:
    - if: $TRUSTEDOSS_API_URL == null || $TRUSTEDOSS_API_URL == ""
      when: never
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
      when: always

# Default branch: the baseline key
trusca-sarif-baseline:
  extends: .trustedoss-sarif-baseline
  environment:
    name: trusca-baseline
    action: access
  rules:
    - if: $TRUSTEDOSS_API_URL == null || $TRUSTEDOSS_API_URL == ""
      when: never
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
      when: always
```

## Good to know

- A refused upload does not fail the job. It leaves a warning in the log.
- If you scan parts separately (a monorepo or a matrix), give each part its own `TRUSTEDOSS_SCAN_TARGET`.
- For SCA you can also upload the SBOM and let BomLens Portal match vulnerabilities. See [SBOM upload](https://bomlens.github.io/bomlens-portal/docs/ci-integration/sbom-upload).
- The full description of the settings is in the [BomLens Portal SARIF upload guide](https://bomlens.github.io/bomlens-portal/docs/ci-integration/sarif-upload).
