---
id: pipeline-design
title: 전사 파이프라인 설계
sidebar_label: 파이프라인 설계
description: SAST, SCA, 시크릿 탐지, 컨테이너 보안, IaC 보안, DAST 여섯 영역을 하나의 CI 파이프라인으로 통합하는 설계 방법을 안내합니다.
sidebar_position: 9
---

# 전사 파이프라인 설계

SAST, SCA, 시크릿 탐지, 컨테이너 보안, IaC 보안, DAST 6개 영역을 하나의 파이프라인으로 통합하는 설계 방법을 안내합니다.
각 영역 페이지에서 다룬 개별 설정을 실제 운영 환경에 맞게 조합하는 방법에 집중합니다.

:::tip 아래 설정은 예시입니다. 작동하는 전체 구현은 참조 저장소에
이 페이지의 YAML·명령은 핵심을 보여주는 예시입니다. 복사해 바로 쓸 수 있는 전체 파이프라인(정책 파일·샘플 앱 포함)은 [Best Practice 저장소](/ai-coding/best-practice-repo)에서 확인하세요.
:::

:::note 예시의 태그 표기와 실제 운영 설정
아래 예시는 읽기 쉽도록 `@v7` 같은 태그를 그대로 썼습니다. 태그는 나중에 다른 커밋을 가리키도록 바뀔 수 있으므로, 실제 운영 워크플로에서는 액션을 커밋 SHA로 고정하고 `permissions:` 로 잡마다 필요한 권한만 부여하세요. 이유와 방법은 [파이프라인 자체 보안](/devsecops/pipeline-security)에서 다룹니다.
:::

## 파이프라인 설계 원칙

**병렬 실행**: 독립적인 검사는 병렬로 실행해 전체 파이프라인 소요 시간을 최소화합니다. SAST·SCA·시크릿 탐지는 서로 의존성이 없으므로 동시에 실행할 수 있습니다.

아래 통합 워크플로의 각 잡은 영역별 페이지의 설정을 그대로 가져온 것입니다. SCA 잡의 `.grype.yaml` 예외 관리와 보관 정책은 [SCA](./sca)에, 나머지 영역은 각 페이지에 설명이 있습니다.

**단계별 게이트**: 빠른 검사(시크릿·SAST)를 앞에 두고 느린 검사(DAST)를 뒤에 배치합니다. 앞 단계가 실패하면 뒤 단계를 실행할 필요가 없으므로 불필요한 자원 소비를 줄입니다.

**실패 정책 분리**: 즉시 차단(Hard Fail)과 경고만(Soft Fail)을 명확히 구분합니다. 팀이 수용 가능한 수준에서 시작해 점진적으로 강화하는 방식이 실제 도입 성공률을 높입니다.

**결과 보존**: 모든 검사 결과를 아티팩트로 보관합니다. 감사 대응·트렌드 분석·재현을 위해 일정 기간 유지하는 것이 중요합니다.

---

## 파이프라인 전체 구조

| 단계 | 검사 항목              | 실행 시점  | 실패 정책      | 소요 시간 |
| ---- | ---------------------- | ---------- | -------------- | --------- |
| 1    | 시크릿 탐지 (Gitleaks) | PR         | Hard Fail      | ~1분      |
| 2    | SAST (Semgrep)         | PR         | Hard Fail      | 2~5분     |
| 2    | SCA (syft+grype)       | PR         | Hard Fail      | 2~3분     |
| 2    | IaC 보안 (Checkov)     | PR         | Hard Fail      | 1~2분     |
| 3    | 컨테이너 보안 (Trivy)  | Push/Merge | Hard Fail      | 3~5분     |
| 4    | DAST (ZAP Baseline)    | Push/Merge | Soft Fail→Hard | 5~10분    |

2단계 검사들은 병렬 실행으로 전체 소요 시간을 5분 내로 유지할 수 있습니다.

:::tip SCA 잡을 BomLens로 구성할 수도 있습니다
아래 `sca` 잡은 syft와 grype를 씁니다. SBOM과 함께 고지문(NOTICE)과 위험 리포트까지 CI에서 만들려면 [BomLens](https://github.com/sktelecom/bomlens)로 바꿀 수 있습니다. `.grype.yaml` 예외 관리를 유지하는 구성은 [SCA: BomLens로 구성하기](./sca#bomlens로-구성하기)에, BomLens 단독 구성은 [30분 Quick CI/CD: BomLens로 구성하기](/ai-coding/cicd-quick#bomlens로-구성하기-선택)에 예시가 있습니다. BomLens는 스캔 컨테이너를 띄우므로 GitLab CI에서는 `docker:dind` 서비스가 필요하고, 첫 실행은 이미지 다운로드로 SCA 잡 소요 시간이 길어집니다.
:::

### 실제 분할 사례: TRUSCA

오픈소스 프로젝트 TRUSCA 는 워크플로우를 스물다섯 개로 나눠 운영합니다. 트리거를 기준으로 보면
설계 의도가 드러납니다.

| 실행 시점   | 워크플로우                                                                                                                                                                                                                                                                  | 성격                         |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| PR          | [secret-scan](https://github.com/trustedoss/trusca/blob/main/.github/workflows/secret-scan.yml) · [sast](https://github.com/trustedoss/trusca/blob/main/.github/workflows/sast.yml) · [codeql](https://github.com/trustedoss/trusca/blob/main/.github/workflows/codeql.yml) | 빠르게 끝나는 차단 검사      |
| PR          | [screenshot-size-gate](https://github.com/trustedoss/trusca/blob/main/.github/workflows/screenshot-size-gate.yml) · [ui-gates](https://github.com/trustedoss/trusca/blob/main/.github/workflows/ui-gates.yml)                                                               | 산출물 품질 게이트           |
| 야간 스케줄 | [sca-self](https://github.com/trustedoss/trusca/blob/main/.github/workflows/sca-self.yml) (07:00) · [ci](https://github.com/trustedoss/trusca/blob/main/.github/workflows/ci.yml) 의 e2e job (04:00)                                                                        | 오래 걸리는 전수 검사        |
| 30분 주기   | [demo-health-canary](https://github.com/trustedoss/trusca/blob/main/.github/workflows/demo-health-canary.yml)                                                                                                                                                               | 운영 중인 데모 상태 감시     |
| 주 1회      | [dogfood-scan](https://github.com/trustedoss/trusca/blob/main/.github/workflows/dogfood-scan.yml) (일요일 07:00, 수동 실행도 가능)                                                                                                                                          | 자사 도구로 자기 저장소 스캔 |

핵심은 **PR 에 무엇을 넣지 않을지 정한 것**입니다. 시크릿과 SAST 처럼 몇 분 안에 끝나는 검사만
PR 에 두고, SBOM 재생성이나 종단 테스트처럼 오래 걸리는 것은 야간으로 뺐습니다. PR 이 느려지면
개발자가 우회할 방법을 찾기 때문입니다.

같은 검사를 두 시점에 두는 경우도 있습니다. codeql 은 PR 에서 변경분을 보고, 매주 월요일
01:30 에 전체를 다시 봅니다. 새 규칙이 나중에 추가되어도 기존 코드가 재검사됩니다.

---

## GitHub Actions 통합 워크플로우

### PR 단계 (병렬 실행)

```yaml
# .github/workflows/devsecops-pr.yml

name: DevSecOps — PR Check

on:
  pull_request:
    branches: [main, develop]

jobs:
  # 1단계: 시크릿 탐지 (가장 먼저)
  secret-detection:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: gitleaks/gitleaks-action@v3
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}

  # 2단계: 병렬 실행
  sast:
    runs-on: ubuntu-latest
    needs: secret-detection
    permissions:
      contents: read
    container:
      image: semgrep/semgrep
    steps:
      - uses: actions/checkout@v7
      - run: semgrep ci
        env:
          SEMGREP_RULES: p/owasp-top-ten p/security-audit

  sca:
    runs-on: ubuntu-latest
    needs: secret-detection
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
      - uses: anchore/sbom-action@v0
        with:
          format: cyclonedx-json
          output-file: sbom.cdx.json
      - uses: anchore/scan-action@v7
        with:
          sbom: sbom.cdx.json
          fail-build: true
          severity-cutoff: high
          config: .grype.yaml
      - uses: actions/upload-artifact@v7
        with:
          name: sbom-${{ github.sha }}
          path: sbom.cdx.json

  iac:
    runs-on: ubuntu-latest
    needs: secret-detection
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
      - uses: bridgecrewio/checkov-action@v12
        with:
          directory: .
          framework: terraform,kubernetes,dockerfile
          soft_fail: false
```

### Push/Merge 단계 (컨테이너·DAST)

```yaml
# .github/workflows/devsecops-merge.yml

name: DevSecOps — Post Merge

on:
  push:
    branches: [main]

jobs:
  container-security:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
      - name: Build image
        run: docker build -t myapp:${{ github.sha }} .
      - uses: aquasecurity/trivy-action@v0.36.0
        with:
          image-ref: myapp:${{ github.sha }}
          exit-code: 1
          severity: HIGH,CRITICAL
          ignore-unfixed: true

  dast:
    runs-on: ubuntu-latest
    needs: container-security
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
      - name: Start application
        run: |
          docker compose up -d
          sleep 15
      - uses: zaproxy/action-baseline@v0.15.0
        with:
          target: http://localhost:8080
          fail_action: false # 초기 도입 시 Soft Fail
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: zap-report-${{ github.sha }}
          path: report_html.html
```

---

## GitLab CI 통합 파이프라인

```yaml
# .gitlab-ci.yml (전체 통합)

stages:
  - secret-scan
  - code-scan
  - build-scan
  # 스테이지 이름을 'dast'로 하면 GitLab에 따라 파이프라인 생성이 실패합니다
  - dast-test

variables:
  IMAGE_TAG: $CI_REGISTRY_IMAGE:$CI_COMMIT_SHA

secret-detection:
  stage: secret-scan
  image: ghcr.io/gitleaks/gitleaks:latest
  script:
    - gitleaks git . --exit-code 1
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"

sast:
  stage: code-scan
  image: semgrep/semgrep:latest
  script:
    - semgrep ci --config p/owasp-top-ten --error
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"

sca:
  stage: code-scan
  image: ubuntu:22.04
  script:
    # ubuntu 기본 이미지에는 curl이 없음
    - apt-get update -qq && apt-get install -y -qq curl ca-certificates
    - curl -sSfL https://get.anchore.io/syft
      | sh -s -- -b /usr/local/bin
    - curl -sSfL https://get.anchore.io/grype
      | sh -s -- -b /usr/local/bin
    - syft . -o cyclonedx-json=sbom.cdx.json
    - grype sbom:sbom.cdx.json --fail-on high --config .grype.yaml
  artifacts:
    paths: [sbom.cdx.json]
    expire_in: 90 days
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"

iac-security:
  stage: code-scan
  image: bridgecrew/checkov:latest
  script:
    - checkov -d . --framework terraform,kubernetes,dockerfile
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"

container-security:
  stage: build-scan
  image: docker:27
  services:
    - docker:27-dind
  variables:
    DOCKER_TLS_CERTDIR: '/certs'
  script:
    # docker 이미지에는 trivy가 없으므로 설치합니다.
    # 설치 스크립트와 바이너리를 모두 검증한 릴리스 태그로 고정합니다(main이나 latest 금지).
    - apk add --no-cache curl
    - curl -sSfL https://raw.githubusercontent.com/aquasecurity/trivy/v0.76.2/contrib/install.sh
      | sh -s -- -b /usr/local/bin v0.76.2
    - docker build -t $IMAGE_TAG .
    - trivy image --severity HIGH,CRITICAL
      --exit-code 1 --ignore-unfixed $IMAGE_TAG
  rules:
    - if: $CI_COMMIT_BRANCH == "main"

dast:
  stage: dast-test
  image: ghcr.io/zaproxy/zaproxy:stable
  script:
    # DAST는 배포된 환경을 대상으로 실행 (CI 잡 안에서 앱을 직접 띄우지 않음)
    # STAGING_URL은 CI/CD 변수로 등록 (예: https://staging.example.com)
    - zap-baseline.py -t $STAGING_URL
      -r zap-report.html -I # -I: 실패해도 계속 (Soft Fail)
  artifacts:
    paths: [zap-report.html]
    expire_in: 30 days
  rules:
    - if: $CI_COMMIT_BRANCH == "main"
```

---

## 멀티 저장소 정책 일관성

:::tip 재사용 가능한 워크플로우로 정책을 중앙 관리하세요
:::

**GitHub Actions Reusable Workflow**: 공통 워크플로우를 별도 저장소(예: `your-org/security-workflows`)에 관리하고 각 프로젝트에서 `uses: your-org/security-workflows/.github/workflows/devsecops-pr.yml@main`으로 참조합니다. 정책 변경 시 한 곳만 수정하면 전체 저장소에 즉시 반영됩니다.

**GitLab CI 템플릿**: `include:` 키워드로 중앙 저장소의 CI 템플릿을 참조합니다. 프로젝트별 오버라이드는 `extends:`로 처리하면 기본 정책을 유지하면서 예외를 허용할 수 있습니다.

**정책 파일 동기화**: `.grype.yaml`, `.gitleaks.toml`, `.trivyignore`(플레인 텍스트만 자동 로드, YAML 형식은 `--ignorefile` 지정 필요) 같은 정책 파일을 별도 저장소에서 관리하고 각 프로젝트에 git submodule 또는 파일 복사 스크립트로 배포합니다. 정책 파일의 버전 이력이 보존되어 감사 대응에 유리합니다.

---

## 빌드 실패 시 개발자 안내

:::warning 빌드 실패 메시지는 개발자가 즉시 행동할 수 있어야 합니다
"취약점 발견"만 알리면 개발자가 무엇을 해야 할지 모릅니다.
:::

**명확한 실패 원인**: 어떤 패키지의 어떤 CVE인지, 어떤 파일의 어떤 라인인지 메시지에 포함합니다. 원인이 불분명한 실패는 개발자의 불신과 알림 무시로 이어집니다.

**수정 방법 안내**: 가능하면 "이 버전으로 업그레이드하세요" 같은 구체적 조치를 메시지에 포함합니다. grype는 fix 버전을 자동으로 표시하므로 별도 작업 없이 수정 안내가 제공됩니다.

**예외 처리 경로**: 즉시 수정이 불가능한 경우 예외 신청 방법(담당자·문서 링크)을 빌드 실패 메시지에 안내합니다. 예외 경로가 없으면 개발자가 무력감을 느끼거나 보안 검사를 우회하려는 시도가 발생합니다.

---

## 다음 단계

- (선택) 검사 결과를 TRUSCA에 모으기: [TRUSCA에 검사 결과 올리기](./trusca-upload)
- 배포 후 지속적 모니터링·자동 패치: [모니터링·자동 교정](./monitoring)
- ISO/IEC 18974 요구사항 매핑: [ISO 표준 연계](./iso-mapping)
