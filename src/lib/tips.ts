// チェックポイントを通るたびに開く「防災メモ」。内容は出典のページで確かめたものだけを書く。

export interface Tip {
  id: string;
  title: string;
  body: string;
  source: { label: string; url: string };
}

export const TIPS: readonly Tip[] = [
  {
    id: "kinkyu-vs-hinanjo",
    title: "「緊急避難場所」と「避難所」はちがう",
    body: "指定緊急避難場所は、災害の危険から命を守るために緊急的に避難する場所で、洪水・地震などの災害の種類ごとに指定されています。指定避難所は、災害の危険がなくなるまでの一時的な避難施設です。災害発生時には、指定避難所ではなく、その災害に対応している指定緊急避難場所へ避難してください。",
    source: {
      label: "国土地理院「指定緊急避難場所・指定避難所データ」",
      url: "https://www.gsi.go.jp/bousaichiri/hinanbasho.html",
    },
  },
  {
    id: "dont-move",
    title: "大きな災害のときは、まず「むやみに移動を開始しない」",
    body: "安全を確かめたうえで、職場や外出先などで待機するのが基本です。発災直後に一斉に歩き出すと、二次災害に巻き込まれるおそれがあります。この地図の「帰り道」は、落ち着いてから歩く日のための下見です。",
    source: {
      label: "練馬区「帰宅困難者対策」",
      url: "https://www.city.nerima.tokyo.jp/kurashi/bosai/kitaku_konnan.html",
    },
  },
  {
    id: "station",
    title: "災害時帰宅支援ステーション",
    body: "九都県市は、徒歩で帰宅する人のために、コンビニエンスストア・ファミリーレストラン・ガソリンスタンドなどと協定を結んでいます。協定のお店は入口付近にステッカーを貼り、水道水・トイレ・道路や災害の情報・一時的な休憩の場を提供します。",
    source: {
      label: "横浜市「徒歩帰宅者への支援について」",
      url: "https://www.city.yokohama.lg.jp/kurashi/bousai-kyukyu-bohan/bousai-saigai/wagaya/jishin/place/konnan/20170131153716.html",
    },
  },
  {
    id: "distance",
    title: "10 km と 20 km が目安",
    body: "首都直下地震の想定では、自宅まで 10 km 以内は「帰宅可能」、10〜20 km は 1 km 長くなるごとに帰宅困難となる人の割合が 10% ずつ増え、20 km 以上は「帰宅困難」とされています。",
    source: {
      label: "京都府「帰宅困難者対策」（中央防災会議 首都直下地震対策専門調査会報告より）",
      url: "https://www.pref.kyoto.jp/kikikanri/kitakukonnan.html",
    },
  },
  {
    id: "ichiji",
    title: "帰れない人を受け入れる「一時滞在施設」",
    body: "職場などで待機できない帰宅困難者を受け入れる施設で、概ね 3 日間程度の受け入れができ、飲料水や情報などを提供します。",
    source: {
      label: "練馬区「帰宅困難者対策」",
      url: "https://www.city.nerima.tokyo.jp/kurashi/bosai/kitaku_konnan.html",
    },
  },
  {
    id: "practice",
    title: "一度、歩いて帰る練習を",
    body: "道路が通れなくなる場合に備えて複数のルートを考えておくこと、歩きやすい靴を職場に用意しておくこと、職場から自宅まで実際に歩いてみることがすすめられています。",
    source: {
      label: "練馬区「帰宅困難者対策」",
      url: "https://www.city.nerima.tokyo.jp/kurashi/bosai/kitaku_konnan.html",
    },
  },
  {
    id: "2011",
    title: "2011 年 3 月 11 日の首都圏",
    body: "東日本大震災のとき、首都圏では約 515 万人の帰宅困難者が発生しました。",
    source: {
      label: "内閣府「平成 27 年版 防災白書」第 1 部 第 1 章 第 2 節 2-4",
      url: "https://www.bousai.go.jp/kaigirep/hakusho/h27/honbun/1b_1s_02_04.html",
    },
  },
];

/** n 番目（0 始まり）のチェックポイントで開くメモ */
export function tipFor(index: number): Tip {
  const i = ((Math.floor(index) % TIPS.length) + TIPS.length) % TIPS.length;
  return TIPS[i];
}
