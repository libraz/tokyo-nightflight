# ![東京夜間飛行 — Tokyo Night Flight](docs/images/tokyo-night-flight.jpg)

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Data license](https://img.shields.io/badge/data-ODbL--1.0-blue)](public/data/LICENSE.txt)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-blue?logo=typescript)](https://www.typescriptlang.org/)
[![three.js](https://img.shields.io/badge/three.js-r187-black?logo=three.js)](https://threejs.org/)
[![Demo](https://img.shields.io/badge/demo-tokyo--nightflight.libraz.net-2563eb)](https://tokyo-nightflight.libraz.net/)

Tokyo Night Flight（東京夜間飛行）は、夜の東京都心の上空をブラウザの中で飛ぶデモです。three.js で描く静的なページです。建物は国土交通省の 3D 都市モデル PLATEAU による実在のもので、お台場から東京タワー、渋谷、新宿、皇居、東京スカイツリーを巡って元の場所へ戻ります。

[デモを開く](https://tokyo-nightflight.libraz.net/)

> Astra 6.3 の試験として作った実験作です。

## できること

- 東京 23 区の LOD2 建物に、窓明かりと高層ビルの航空障害灯を描き足しています。
- 街灯に照らされた道路、車の流れ、線路、駅のホーム、列車を OpenStreetMap の形状から描きます。
- 山手線、中央線快速、中央・総武線各駅停車、埼京線の計12区間では、路線ごとの帯色をまとった列車が駅で約15秒停車します。
- 東海道・東北新幹線の計8区間では、流線形の列車が区間ごとに速度を変えて走ります。東京駅と品川駅では、編成全体が収まる線路で約20秒停車します。速度や停車時間、編成は映像用の設定です。
- 東京湾と川が街を映し、波が光を縦に引き伸ばします。
- 鉄骨を組んだ東京タワー、東京スカイツリーのライティング、季節ごとの白いライトアップと短い虹色の演出を見せるレインボーブリッジがあります。
- 東京スカイツリーは[公式の照明デザイン](https://www.tokyo-skytree.jp/about/design/lighting/)を参考に、3分間の演出を繰り返します。日没頃は月別に概算した点灯開始の演出、それ以外は深夜も含め日替わりの通常演出を表示します。`?skytree=auto` では日本時間の深夜0時から朝6時まで誕生石色の深夜演出に切り替わります。特別イベントには連動しません。
  URLの末尾に `?at=0.605&paused&skytree=iki` を付けると、カメラを止めて「粋」を鑑賞できます。`iki` を `miyabi`（雅）、`nobori`（幟）、`opening`（点灯開始）、`late`（深夜）に替えて各演出を確認できます。
- 一般の建物は外壁の色が白やベージュから茶、濃色、金属パネルまでばらつき、足元ほど汚れ、根元と狭い道沿いが暗く沈みます。
- 街灯と看板が近くの建物の低層階を照らし、窓ガラスには向かいの建物の明かりが映ります。
- 低く漂う霞が遠くほど濃くなり、下の街明かりの色を帯びます。
- 太陽高度ひとつですべての光が決まります。航空写真の地面が見える昼の表示は、メニューの「飛行」タブにあります。
- 雲、月、星を描き、ブルームとトーンマッピングをかけています。

## スクリーンショット

<p align="center">
  <a href="docs/images/rainbow-bridge.jpg"><img src="docs/images/rainbow-bridge.jpg" width="49%" alt="月明かりの東京湾に虹色に灯るレインボーブリッジ"></a>
  <a href="docs/images/tokyo-skytree.jpg"><img src="docs/images/tokyo-skytree.jpg" width="49%" alt="隅田川の向こうに金色に灯る東京スカイツリー"></a>
  <br>
  <a href="docs/images/shinjuku.jpg"><img src="docs/images/shinjuku.jpg" width="49%" alt="新宿の高層ビル街と夜の新宿御苑"></a>
  <a href="docs/images/wireframe.jpg"><img src="docs/images/wireframe.jpg" width="49%" alt="ワイヤーフレーム表示のレインボーブリッジと湾岸"></a>
</p>

## はじめに

[デモ](https://tokyo-nightflight.libraz.net/)は何も入れずに開けます。手元で動かす場合は、Node 24 と Yarn 4 を `mise.toml` で固定しています。

```sh
yarn install
yarn dev        # http://localhost:5173
yarn build      # dist/ に静的サイトを出力
yarn data       # OpenStreetMap から道路・水域・公園のデータを再生成
node scripts/park-relief.ts  # 国土地理院の標高タイルから公園の陰影を再生成
yarn tiles      # PLATEAU のタイルを自前のストレージに複製する
yarn test       # 単体テスト
yarn capture --matrix quick --label <name>  # Chrome を表示して撮影とフレーム時間を記録
```

`yarn capture` の出力先は `backup/captures/<name>/` です。`--against <other>` を付けると以前の撮影とフレーム時間を比べます。同じマシンでも撮影ごとにフレーム時間がぶれるので、比べる撮影は続けて撮ってください。

`yarn data` が必要なのは、範囲を変えるときと新しい地図データを取り込むときだけです。地上の描画はこのスナップショットに合わせて調整してあるので、生成済みのファイルをリポジトリに入れています。

建物は PLATEAU から直接読み込みません。`yarn tiles` はタイルセットを一度だけダウンロードし、ページに必要な形へ詰め直し（頂点を共有する形で形状を再エンコードし、テクスチャを描画する大きさまで縮小し、ページが読まない属性を除きます）、gzip して rclone でアップロードします。`src/datasets.ts` はその複製を指しています。自分で複製を配信するときだけ実行してください。手順は `scripts/mirror-tiles.ts` の冒頭にあります。

ページを開くと、短い解説と注意書きのあるスタート画面が出ます。注意書きはスマートフォンとパソコンで内容が変わります。「離陸する」を押すまで重い読み込みは始まりません。押すと離陸をモチーフにしたローディング画面に切り替わり、街の準備ができたところで飛行の映像へつながります。

| 操作                      | 動き                             |
| ------------------------- | -------------------------------- |
| ドラッグ                  | 見まわす                         |
| ダブルクリック            | 視点を戻す                       |
| ホイール / ピンチ         | 速度を変える                     |
| スペース / 一時停止ボタン | 一時停止                         |
| T                         | 昼夜を切り替える                 |
| H                         | 文字の表示を切り替える           |
| W                         | ワイヤーフレーム表示を切り替える |
| P                         | 写真テクスチャを切り替える       |

画面の左上に高度と対地速度、左下にこれから近づく地区の名前を表示します。

メニューは「飛行」「操作」「情報」のタブに分かれています（スマートフォンとタブレットでは「操作」がありません）。「飛行」には現在の速度が km/h で表示され、−/+ ボタンとスライダーで変えられます。昼の表示、ワイヤーフレーム表示、写真テクスチャもここのスイッチで切り替えられます。

スマートフォンとタブレットでは、視点をルートの進行方向に固定し、この先に見える建物を先に読み込めるようにしています。描画する画素数を減らし、建物は小さめのキャッシュに読み込みます。読み込みが追いつくよう、最高速度も約 360 km/h に抑えています。端末に応じて選ばれる描画品質は、URL に `?quality=low` か `?quality=high` を付けると変えられます。

写真のテクスチャがあるエリアも、タイルのキャッシュを建物に回すため、既定では外壁を描き起こして表示します。メニューの写真テクスチャのスイッチか、URL の `?photos=on` で写真を使う表示にできます。

右下の BGM ボタンで「Midnight Metropolis」のループ再生と一時停止を切り替えます。BGM は最初からオンで、「離陸する」を押すと再生が始まります。Suno で生成した曲を libsonare で −23 LUFS に調整しています。

「操作」タブにはこの操作一覧、「情報」タブにはソースコードへのリンクとデータの出典、言語の切り替えがあります。このリポジトリへは、スタート画面とメニューの GitHub ボタンからも移れます。表示は英語と日本語で、ブラウザの言語設定に従います。URL に `?lang=ja` か `?lang=en` を付けると固定できます。

## データと出典

| 対象                   | 出典                                                                                                                                                                                         | 条件                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 建物、橋               | 国土交通省 [PLATEAU](https://www.mlit.go.jp/plateau/)                                                                                                                                        | PLATEAU サイトポリシー（CC BY 4.0 互換）。配信用に詰め直し、表示時に加工しています。複製から配信しています。 |
| 道路、鉄道、水域、公園 | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors。[OpenFreeMap](https://openfreemap.org) のタイル（© [OpenMapTiles](https://www.openmaptiles.org/) スキーマ）から生成 | ODbL 1.0。`public/data/` に収録しています。                                                                  |
| 鉄道の線路と停車位置   | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors。[BBBike の東京データ](https://download.bbbike.org/osm/bbbike/Tokyo/) から照合                                       | ODbL 1.0。`src/shinkansen.ts` と `src/ground/local-runs.ts` の線路対応表。                                   |
| 公園の陰影             | 国土地理院 [標高タイル](https://maps.gsi.go.jp/development/ichiran.html#dem) を加工                                                                                                          | `public/data/park-relief.json` に収録しています。                                                            |
| 航空写真               | 国土地理院 [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)                                                                                                                   | 国土地理院コンテンツ利用規約（出典の明示）。実行時に読み込みます。国会議事堂周辺の作成にも参考にしています。 |

同梱しているソフトウェアは [`public/THIRD-PARTY-NOTICES.txt`](public/THIRD-PARTY-NOTICES.txt) にまとめています。

このプロジェクトは、東京タワーおよび東京スカイツリーの運営者とは関係がありません。名称は経路上の場所を示すためだけに使っています。

## ライセンス

ソースコードは [MIT](LICENSE) です。`public/data/ground.json` と `public/data/parks.json` は OpenStreetMap から派生したデータで、こちらは [ODbL 1.0](public/data/LICENSE.txt) です。
