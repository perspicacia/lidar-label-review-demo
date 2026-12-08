# LiDAR 3D Label Review Assistant

작업자가 붙인 차량 라벨이 실제 차량과 맞는지 데이터 매니저나 검수자가 마지막으로 확인하는 도구입니다. 비상업 발표용 프로젝트입니다.

**[검수도우미 작업 화면 바로 열기](https://perspicacia.github.io/lidar-label-review-demo/)** · [사진 속 세단부터 검수하기](https://perspicacia.github.io/lidar-label-review-demo/#frame=315967377160082000&box=5f3dca70-6b34-4247-9808-c5eb6c3fdd2e)

![동일 차량의 점군, 기존 상자, 전방 사진과 사람의 판정 버튼이 보이는 검수 화면](docs/workbench.png)

센서가 잰 점과 기존 3D 상자는 서로 다른 정보입니다. 파랑·주황·빨강은 무엇을 먼저 살펴볼지 알려 주는 제안이며, 오류율이나 자동 승인을 뜻하지 않습니다.

### 직접 해보기
1. 위 **사진 속 세단부터 검수하기**를 열고 같은 차의 전방 사진과 세 방향의 점을 비교합니다. 화면의 상자는 센서가 그린 선이 아니라 기존 라벨입니다.
2. 판단이 어려우면 **보류**를 누르고 이유를 적은 뒤 **저장하고 다음**을 누릅니다. 같은 항목으로 돌아가면 저장한 판단이 보입니다.
3. 두 링크 모두 점군은 **전체 보기**로 엽니다. 기본 링크에서는 안에 점이 한 개뿐인 상자, 세단 링크에서는 원본 점이 424개인 상자가 선택돼 있습니다. 그 상자를 크게 보려면 **선택 상자에 맞춤**을 누르세요.
4. 점군 위의 **빨강·주황·파랑** 버튼에서 현재 프레임의 색별 개수를 확인하세요. 색을 누르면 그 색의 검수 목록이 열리고, 다시 누르면 전체 목록으로 돌아갑니다. 전체 보기의 점군에는 주변 상자도 함께 보입니다.

### 제공 범위
- **공개 시연:** 설치나 로그인 없이 쓸 수 있습니다. GitHub Pages는 실측점·사진·공개 라벨·비교 결과를 정적 파일로 제공합니다. 판단과 메모는 **현재 탭의 세션 저장소**에만 남습니다. 서버에 전송하지 않으며, 탭을 닫으면 사라질 수 있습니다. 공유 기록 시스템은 아닙니다.
- **데이터:** 공개 도로 장면 1개, 시점 14개, 기존 상자 1,271개(같은 차량의 다른 시점 포함). 새 추론을 실행하지 않고 이미 계산한 비교 결과를 사용합니다. 지원하는 선택은 확인·수정·보류·제외이며, 원본 데이터는 바꾸지 않습니다.
- 회사 자료, 실제 검수자의 메모, 인증 정보, 모델 가중치는 포함하지 않습니다. 이 데모로 오류 발견율·검수 시간·모델 정확도 개선을 측정하지 않았습니다.

### 공개판 로컬 미리 보기
프로젝트 루트에서 `python3 -m http.server 8000 --bind 127.0.0.1 --directory docs` 를 실행하고 `http://127.0.0.1:8000/` 에 접속합니다. 정적판에서는 로컬로 열어도 탭 안에서만 판단을 저장합니다.

### 자료와 이용 조건
- 실측점, 원본 상자, 카메라 사진: [Argoverse 2 Sensor](https://argoverse.github.io/user-guide/datasets/sensor.html), © 2018–2022 Argo AI, LLC. 캡처·크롭·점 시각화를 포함한 데이터 파생물은 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)입니다. [제공자 약관](https://argoverse.github.io/user-guide/terms_and_conditions.html).
- 라이다 개념: [Equator Studios · LiDAR Point Cloud](https://equatorstudios.com/lidar-point-cloud/). 개념을 한국어로 요약했고 Equator의 그림은 사용하지 않았습니다.
- 비교용 추론: [AutowareFoundation · CenterPoint tiny v4.1](https://huggingface.co/AutowareFoundation/lidar_centerpoint/tree/v4.1). 모델 가중치는 포함하지 않습니다.
