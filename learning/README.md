# 学習用の選択肢・ポイント

このJSONは2026-09-12に実シートから作成し、以後の教材修正を反映した編集用の写しです。実行時は既存Sheets `chemistry` をGAS経由で読みます。JSONを編集しただけでは公開教材は変わりません。シートの最新値と比較し、対応するセルだけを更新して読み戻します。rec/userStatsは対象外です。

- inorganic.json：既存A:Mに、N learning_point、O/P/Q a/b/c_distractors_json、R a_context、S b_prompt、T c_prompt、U learning_status、V question_id、W b_answerを追加。b_answerはBの正答で、元のD条件と分離。
- reactions.json：A:Eを維持・必要箇所訂正、F product_distractors_json、G reagent_distractors_json、H learning_point、I question_id、J learning_status。
- experiments.json：実シート名はexperiment。A question、B:E候補1〜4、F answer（元の候補番号）、G explanation、H question_id。空の候補は表示せず、元番号を付けたままシャッフルして採点する。
- compounds.json：A:F既存データ、G choice_ids_json、H learning_point。候補IDは文字列配列。Eは原子、Fは結合を表すJSON。

誤答JSONは `[{"text":"候補","reason":"区別するポイント"}]`。正解と重複しない1〜3件とし、化学的に同じ意味の別表現も重複として避けます。理由がポイントと同一なら画面に重ねて表示しません。無機A/Cの色名は全候補に同じ規則で色を付けます。

保留は `learning_status=保留`。無機inorg-082（2NO2+水の反応を他の総括反応と条件分離できない行）、inorg-087（inorg-050と同じZn(OH)2の錯形成）、有機org-r-001/002（org-r-003と重複）を保持したまま出題から外しました。行番号は見出しを含めるとそれぞれ83/88、2/3です。

マルトースとラクトースは左の環の4位の置換基と1位の結合方向が異なります。従来の出題候補の組合せを維持します。分類はCompoundTypeQuizの明示的な候補規則を使います。

検証：Viteを5173番で起動し、`PLAYWRIGHT_MODULE=<playwrightの絶対パス> node scripts/validate-learning.cjs` を実行します。全行の読込・候補・分類・正解位置の対応を検査します。実内容の第三者審査や実機確認とは区別してください。

## 2026-09-13 増補

experiments.jsonは既存18問＋有機60問＋無機60問。実シートexperimentのI category、J unitを追加。category空欄は既存互換でorganic。A:Hは元の順序、既存18問は本文・正答・IDを維持。org-k-001〜060、inorg-k-001〜060が追加ID。ランタイムはSheetsをGAS経由で読むため、JSONだけの変更は公開教材反映ではない。追加本文は全問自己点検、独立審査は未確認。

## 2026-12-16 構造式と出題内容

原子と結合を更新する場合は `node scripts/validate-structures.mjs`、問題や選択肢を更新する場合は `node scripts/validate-materials.mjs` を実行します。出題数を計画的に変更する場合は、検査の期待数も確認します。

- 芳香環から省略した水素はCHの一部として数えます。イオンには N⁺、O⁻、Na⁺ を使用します。高分子では左右の接続位置を `*` とし、それぞれを隣接する原子と単結合で結びます。端の水素は付けません。
- 通常の解説文では結合線に「–」を使います。半角ハイフンやマイナスを化学式の末尾に置くと、電荷として上付き表示されることがあります。例は –CH₂–CH₂– と COO⁻ です。
- 図を含む出題の検査は、ローカルサーバー起動後に `PLAYWRIGHT_MODULE=<Playwrightのパス> node scripts/validate-organic.cjs` で実行します。引数にモード番号1〜5を渡すと該当モードだけを検査します。GASへの通信は模擬します。
