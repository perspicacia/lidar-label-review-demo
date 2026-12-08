# LiDAR 3D Label Review Assistant

작업자가 붙인 차량 라벨이 실제 차량과 맞는지 데이터 매니저나 검수자가 마지막으로 확인하는 도구입니다. 비상업 발표용 프로젝트입니다.

**발표 자료:** [PDF · 5장](docs/presentation/slides.pdf) · [편집용 PowerPoint](docs/presentation/slides.pptx)

![동일 차량의 점군, 기존 상자, 전방 사진과 사람의 판정 버튼이 보이는 검수 화면](docs/workbench.png)

센서가 잰 점과 기존 3D 상자는 서로 다른 정보입니다. 파랑·주황·빨강은 무엇을 먼저 살펴볼지 알려 주는 제안이며, 오류율이나 자동 승인을 뜻하지 않습니다.

### 자료와 이용 조건
- 실측점, 원본 상자, 카메라 사진: [Argoverse 2 Sensor](https://argoverse.github.io/user-guide/datasets/sensor.html), © 2018–2022 Argo AI, LLC. 캡처·크롭·점 시각화를 포함한 데이터 파생물은 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)입니다. [제공자 약관](https://argoverse.github.io/user-guide/terms_and_conditions.html).
- 라이다 개념: [Equator Studios · LiDAR Point Cloud](https://equatorstudios.com/lidar-point-cloud/). 개념을 한국어로 요약했고 Equator의 그림은 사용하지 않았습니다.
- 비교용 추론: [AutowareFoundation · CenterPoint tiny v4.1](https://huggingface.co/AutowareFoundation/lidar_centerpoint/tree/v4.1). 모델 가중치는 포함하지 않습니다.
