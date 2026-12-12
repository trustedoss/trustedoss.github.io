---
id: trusca-upload
title: BomLens Portal에 검사 결과 올리기 (선택)
sidebar_label: BomLens Portal 결과 업로드
description: 시크릿 탐지, SAST, SCA, 컨테이너, IaC, DAST 결과를 SARIF 형식으로 BomLens Portal에 올리는 GitHub Actions·GitLab CI 설정입니다.
sidebar_position: 9.5
---

# BomLens Portal에 검사 결과 올리기 (선택)

:::note
아래 샘플 잡은 아직 실제 GitHub·GitLab 러너에서 처음부터 끝까지 실행해 보지 않았습니다. 테스트 저장소에서 먼저 확인하세요.
:::

[BomLens Portal](https://github.com/bomlens/bomlens-portal)은 CI에서 실행한 여섯 가지 보안 검사의 결과를 프로젝트 화면에 모아 기록하는 오픈소스 포털입니다. 이 페이지는 검사 결과를 SARIF(Static Analysis Results Interchange Format) 2.1.0 파일로 만들어 BomLens Portal 0.25.0 이상에 올리는 설정입니다.

BomLens Portal을 쓰지 않으면 이 페이지는 건너뛰어도 됩니다. [파이프라인 설계](./pipeline-design)의 워크플로우는 그대로이고, 아래 파일은 **따로 추가하는 업로드 전용 설정**입니다. 빌드 차단은 계속 기존 게이트가 맡고, `TRUSTEDOSS_API_URL`을 등록하지 않으면 아래 잡은 실행되지 않습니다.

## 업로드용 검사를 따로 돌리는 이유

차단용 검사는 심각도 필터와 예외 파일(`.grype.yaml`, `.trivyignore` 등)을 씁니다. 이 출력을 그대로 올리면 예외를 추가한 것만으로 결과가 해결된 것처럼 보일 수 있습니다. 그래서 업로드용 검사는 다음과 같이 돌립니다.

- 심각도 필터를 쓰지 않고, 저장소의 예외 파일(`.grype.yaml`, `.trivyignore`, `.gitleaksignore`, `.semgrepignore`, `.checkov.yaml`)을 적용하지 않습니다. Semgrep의 `nosemgrep`과 Checkov의 skip 주석은 결과에 억제 표시로 남으므로 그대로 둡니다.
- 도구 자체의 기본 제외는 남습니다. 예를 들어 Semgrep 1.187.0은 `.semgrepignore`가 없으면 `test/`, `tests/`, `testsuite/`, `*_test.go`, `build/`, `dist/`, `vendor/`, `node_modules/`, `*.min.js` 등을 검사하지 않습니다. 업로드 결과를 저장소 전체를 검사한 결과로 보면 안 됩니다.
- 도구 버전을 고정합니다. 버전이 바뀌면 사라진 결과가 수정된 것인지 판단할 수 없습니다.
- 아래 설정대로 하면 검사 잡에는 API 키가 전달되지 않고, 업로드만 하는 잡에서 키를 씁니다.
- 검사 시간이 그만큼 늘어납니다.

`.gitleaks.toml`의 허용 목록처럼 도구 설정 파일에 넣은 예외는 업로드용 검사에도 적용됩니다. 그런 설정이 있는 검사에는 근거 키를 지정하지 않는 편이 안전합니다.

## 설정 값

| 이름                          | 값                                                               |
| ----------------------------- | ---------------------------------------------------------------- |
| `TRUSTEDOSS_API_URL`          | BomLens Portal 서버 주소(`https`)                                |
| `TRUSTEDOSS_PROJECT_ID`       | 프로젝트 UUID. 프로젝트의 DevSecOps 탭에 있습니다                |
| `TRUSTEDOSS_API_KEY`          | 읽기·쓰기 API 키. PR·MR 실행이 씁니다                            |
| `TRUSTEDOSS_BASELINE_API_KEY` | 업로드가 해결 근거로 인정되는 키. 기본 브랜치 실행만 읽게 합니다 |

근거 키는 BomLens Portal의 DevSecOps 탭에서 Group Admin이 검사별로 지정합니다. 서비스 계정 키를 권장합니다.

저장소에 push 권한이 있는 사람은 PR·MR에서 도는 CI 설정을 바꿔 `TRUSTEDOSS_API_KEY`를 읽을 수 있습니다. 이 프로젝트 하나로 범위를 제한한(`project` 범위) 키를 쓰세요.

## GitHub Actions

1. 환경(environment) `trusca-upload`를 만들고 비밀 `TRUSTEDOSS_API_KEY`를 등록합니다.
2. 환경 `trusca-baseline`을 만들고 배포 브랜치를 기본 브랜치로 제한한 뒤 비밀 `TRUSTEDOSS_BASELINE_API_KEY`를 등록합니다. 이 비밀은 저장소 비밀에 두지 않습니다.
3. 아래 파일을 추가합니다.
4. 저장소 변수(variables)에 `TRUSTEDOSS_API_URL`과 `TRUSTEDOSS_PROJECT_ID`를 등록합니다.

기본 브랜치가 `main`이 아니면 `push` 브랜치를 바꿉니다. fork에서 온 PR은 비밀을 받지 못하므로 업로드하지 않습니다. 요금제에서 환경 기능을 쓸 수 없으면 근거 키를 지정하지 마세요.

```yaml
# .github/workflows/trusca-sarif.yml
# 업로드 전용 워크플로우입니다. 빌드를 차단하지 않습니다.

name: BomLens Portal SARIF Upload

on:
  pull_request:
    branches: [main, develop]
  push:
    branches: [main]
  # schedule:
  #   - cron: '0 3 * * 1'

# ref 하나에 실행 하나만 두어, 기본 브랜치 결과가 push 순서대로 도착하게 합니다.
concurrency:
  group: trusca-baseline-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: false

permissions:
  contents: read

jobs:
  # 검사 잡에는 API 키를 주지 않습니다.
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
          fetch-depth: 0 # 시크릿 탐지는 전체 이력을 봅니다
          persist-credentials: false

      # 저장소에 커밋된 파일이 올라가지 않도록 결과 폴더를 새로 만듭니다.
      # 무시 파일은 이 잡의 체크아웃에서만 지웁니다.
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
          # 저장소를 마운트하지 않으므로 .grype.yaml 을 읽지 않습니다.
          docker run --rm -v "$work:/work" -w /work anchore/grype:v0.121.0 \
            sbom:/work/sbom.cdx.json --by-cve -o sarif=/work/sca.sarif
          cp "$work/sca.sarif" trustedoss-sarif/sca.sarif

      - name: Container
        if: matrix.check == 'container'
        run: |
          work="$(mktemp -d)"
          docker build -t myapp:scan .
          docker save -o "$work/image.tar" myapp:scan
          # 저장소를 마운트하지 않으므로 .trivyignore 를 읽지 않습니다.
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
    # DAST는 PR에서 돌리지 않습니다.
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
          # ZAP은 파일 이름 뒤에 .json 을 붙입니다.
          cp "$work/dast.sarif.json" trustedoss-sarif/dast.sarif
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: trusca-sarif-dast
          path: trustedoss-sarif/dast.sarif

  # 저장소를 체크아웃하지 않는 잡에서만 키를 씁니다.
  upload:
    needs: [scan-source, scan-dast]
    if: always() && vars.TRUSTEDOSS_API_URL != ''
    runs-on: ubuntu-24.04
    continue-on-error: true
    # 기본 브랜치 실행만 근거 키가 있는 환경을 씁니다.
    environment: ${{ (github.event_name == 'push' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && github.ref == format('refs/heads/{0}', github.event.repository.default_branch || 'main') && 'trusca-baseline' || 'trusca-upload' }}
    permissions:
      actions: read # 워크플로우 실행의 생성 시각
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
          # BomLens Portal v0.25.0 의 업로드 스크립트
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

1. **Settings > CI/CD > Variables**에 네 값을 등록합니다. `TRUSTEDOSS_API_URL`과 `TRUSTEDOSS_PROJECT_ID`는 환경 범위(Environment scope)를 전체(`*`)로 둡니다. 두 키는 환경 범위를 아래처럼 지정해야 합니다. 범위를 지정하지 않으면 파이프라인의 모든 잡이 키를 받습니다.
   - `TRUSTEDOSS_API_KEY`: 환경 범위 `trusca-upload`, **Masked**. MR 파이프라인이 보호되지 않은 브랜치에서 돈다면 Protected로 두지 않습니다.
   - `TRUSTEDOSS_BASELINE_API_KEY`: 환경 범위 `trusca-baseline`, **Protected**와 **Masked**. 기본 브랜치를 보호합니다.
   - `STAGING_URL`: DAST가 검사할 배포 환경 주소(예: `https://staging.example.com`). 환경 범위는 전체(`*`)로 둡니다. [파이프라인 설계](./pipeline-design)의 `dast` 잡과 같은 변수입니다.
2. [파이프라인 설계](./pipeline-design#gitlab-ci-통합-파이프라인)의 `.gitlab-ci.yml`을 쓰는 상태에서 아래 파일을 추가합니다. `stages`와 `dast` 잡은 그 파일의 것을 씁니다.

업로드 잡에는 GitLab Runner 17.3 이상이 필요합니다. 아래 파일은 두 업로드 잡에만 `environment`를 선언합니다. 원격 `include`를 가져오지 못하면 기존 게이트를 포함한 파이프라인 전체가 생성되지 않습니다.

```yaml
# .gitlab/trusca-sarif.yml
# .gitlab-ci.yml 맨 위에 아래 두 줄을 더해 불러옵니다.
#   include:
#     - local: .gitlab/trusca-sarif.yml

include:
  # BomLens Portal v0.25.0 의 업로드 잡 정의
  - remote: 'https://raw.githubusercontent.com/bomlens/bomlens-portal/729e98bfb45b2714dfcd010141a96089064e6f89/templates/gitlab-ci.yml'

# 검사 잡은 업로드할 결과만 만듭니다. 빌드를 차단하지 않습니다.
.trusca-scan:
  stage: code-scan
  needs: [] # 앞 단계의 게이트가 실패해도 결과를 올립니다
  allow_failure: true
  variables:
    GIT_DEPTH: 0
  before_script:
    # 저장소에 커밋된 파일이 올라가지 않도록 결과 폴더를 새로 만듭니다.
    - rm -rf trustedoss-sarif && mkdir trustedoss-sarif
    - rm -f .gitleaksignore .checkov.yaml .checkov.yml
    - find . -name .semgrepignore -not -path './.git/*' -delete
  script: [] # 각 잡이 덮어씁니다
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
    # 저장소 밖에서 실행해 .syft.yaml 같은 설정을 읽지 않게 합니다.
    - cd /tmp && syft dir:"$CI_PROJECT_DIR" -o cyclonedx-json=/tmp/sbom.cdx.json
    # 저장소 밖에서 실행해 .grype.yaml 을 읽지 않게 합니다.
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
    # 저장소 밖에서 실행해 .trivyignore 를 읽지 않게 합니다.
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
    - job: dast # 배포 환경 검사 뒤에 실행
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
    # ZAP은 파일 이름 뒤에 .json 을 붙입니다.
    - cp /tmp/dast.sarif.json trustedoss-sarif/dast.sarif
  rules:
    - if: $TRUSTEDOSS_API_URL == null || $TRUSTEDOSS_API_URL == ""
      when: never
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

# 머지 리퀘스트: 일반 업로드 키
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

# 기본 브랜치: 근거 키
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

## 함께 알아 둘 것

- 업로드가 거절되어도 잡은 실패하지 않고 로그에 경고가 남습니다.
- 모노레포나 매트릭스처럼 대상을 나눠 검사하면 갈래마다 `TRUSTEDOSS_SCAN_TARGET`을 다르게 지정합니다.
- SCA는 SBOM을 올려 BomLens Portal이 직접 취약점을 매칭하게 할 수도 있습니다. [SBOM 업로드](https://bomlens.github.io/bomlens-portal/docs/ci-integration/sbom-upload)를 참고하세요.
- 설정의 전체 설명은 [BomLens Portal SARIF 업로드 문서](https://bomlens.github.io/bomlens-portal/docs/ci-integration/sarif-upload)에 있습니다.
