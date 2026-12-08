import type { AnimeItem, CalendarEvent, PureAsmrItem, PureMangaItem, SeriesSource, TrackerStore } from '../types';
import { clearAllLocalCovers } from './coverStorage';
import { addDays, formatDate } from './date';
import { getTauriInvoke } from './links';
import { migrateVolumesToReadFlags } from './series';

export const STORAGE_KEY = 'anime_tracker_data_v9';
export const LEGACY_KEYS = [
  'anime_tracker_data_v8',
  'anime_tracker_data_v7',
  'anime_tracker_data_v6',
  'anime_tracker_data_v5',
];

const IDB_NAME = 'anime_tracker_db';
const IDB_STORE = 'kv';

export function getDefaultSeriesSources(): SeriesSource[] {
  return [
    {
      id: 'src-railgun-novel',
      seriesName: '魔法禁书目录/旧约',
      type: '轻小说',
      title: '魔法禁书目录（旧约·正篇轻小说）',
      status: '已完结',
      unit: '卷',
      watched: 22,
      total: 22,
      watchedByKind: { 正卷: 22, SP: 1, 外传: 0 },
      url: '',
      links: [
        { label: '轻小说文库', url: 'https://www.wenku8.net' },
        { label: '本地书库', url: 'D:\\书库\\魔禁' },
        { label: '漫画第1卷', url: 'D:\\漫画\\魔禁\\Vol01.cbz' },
      ],
      note: '系列核心本篇轻小说，第1季改编第1~6卷（跳过部分短篇卷）',
      volumes: [
        {
          kind: '正卷',
          name: '禁书目录篇',
          date: '2004-04-10',
          links: [
            { label: '轻小说文库', url: 'https://www.wenku8.net' },
            { label: '本地EPUB', url: 'D:\\书库\\魔禁\\01.epub' },
          ],
          intro: '7月20日，上条当麻在自家阳台捡到修女茵蒂克丝。为保护被魔法师史提尔和神裂火织追捕的她，上条第一次卷进魔法世界。',
          read: true,
          notes: [],
        },
        { kind: '正卷', name: '吸血杀手篇', date: '', links: [], intro: '上条为救茵蒂克丝失去了记忆，他和史提尔潜入三泽塾，从炼金术师亚雷欧斯手里救出「吸血杀手」姬神秋沙。', read: true, notes: [] },
        { kind: '正卷', name: '妹妹们篇', date: '', links: [], intro: '上条遇到御坂美琴和她的克隆体御坂妹妹，得知学园都市暗中在做残酷的实验。为了阻止实验，他向最强能力者一方通行发起挑战。', read: true, notes: [] },
        { kind: '正卷', name: '天使坠落篇', date: '', links: [], intro: '上条和父母、茵蒂克丝去海边，却碰上大魔术「天使坠落」，周围人的外表和内在都对调了。', read: true, notes: [] },
        { kind: '正卷', name: '一方通行 / 8月31日篇', date: '', links: [], intro: '同一天的三段故事：一方通行出手保护最后之作；上条被美琴拉去冒充男友；茵蒂克丝被魔法师闇咲逢魔掳走。', read: true, notes: [] },
        { kind: '正卷', name: '使徒十字前夜 / 风斩冰华篇', date: '', links: [], intro: '新学期第一天，茵蒂克丝和风斩冰华交上朋友。三人在地下街被操纵魔像的魔法师雪莉·克伦威尔袭击。', read: true, notes: [] },
        { kind: '正卷', name: '法之书篇', date: '', links: [], intro: '罗马正教的修女奥索拉连同魔道书《法之书》一起被劫。上条、茵蒂克丝和史提尔联手与天草式周旋营救她。', read: true, notes: [] },
        { kind: '正卷', name: '残骸（Remnant）篇', date: '', links: [], intro: '风纪委员白井黑子追查一只被抢走的手提箱，查出犯人是空间移动能力者结标淡希。', read: true, notes: [] },
        { kind: '正卷', name: '大霸星祭篇（上）', date: '', links: [], intro: '学园都市大霸星祭期间，罗马正教准备交易灵装「刺突杭剑」。', read: true, notes: [] },
        { kind: '正卷', name: '大霸星祭篇（下）', date: '', links: [], intro: '接着第9卷，与奥莉亚娜决战，同时揭开「刺突杭剑」交易背后的真相。', read: true, notes: [] },
        { kind: '正卷', name: '亚得里亚海女王篇', date: '', links: [], intro: '上条抽中意大利双人游，在基奥贾拦截罗马正教的女王舰队。', read: true, notes: [] },
        { kind: '正卷', name: '0930事件篇（上）', date: '', links: [], intro: '神之右席的「前方之风」薇丝特入侵学园都市。', read: true, notes: [] },
        { kind: '正卷', name: '0930事件篇（下）', date: '', links: [], intro: '一方通行与猎犬部队开战，上条正面对上薇丝特。', read: true, notes: [] },
        { kind: '正卷', name: 'C文书篇', date: '', links: [], intro: '上条和土御门去法国阿维尼翁破坏灵装「C文书」，迎面撞上「左方之地」泰拉。', read: true, notes: [] },
        { kind: '正卷', name: '暗部抗争篇', date: '', links: [], intro: '学园都市独立纪念日，「Group」「ITEM」等各方暗部乱战。', read: true, notes: [] },
        { kind: '正卷', name: '后方之水篇', date: '', links: [], intro: '「后方之水」阿克亚预告要袭击上条，神裂火织赶到展开圣人对圣人的决战。', read: true, notes: [] },
        { kind: '正卷', name: '英国政变篇（上）', date: '', links: [], intro: '茵蒂克丝被召回英国，和上条一起赴英途中遭遇劫机。', read: true, notes: [] },
        { kind: '正卷', name: '英国政变篇（下）', date: '', links: [], intro: '第二王女凯莉莎联合骑士派发动政变，上条出手营救茵蒂克丝。', read: true, notes: [] },
        { kind: '正卷', name: '暗部 / 滨面篇', date: '', links: [], intro: '「Group」追查机密「Dragon」，滨面仕上带着泷壶理后逃亡。', read: true, notes: [] },
        { kind: '正卷', name: '第三次世界大战篇（1）', date: '', links: [], intro: '俄罗斯向学园都市宣战，背后是神之右席「右方之火」菲亚玛。', read: true, notes: [] },
        { kind: '正卷', name: '第三次世界大战篇（2）', date: '', links: [], intro: '上条、一方通行、滨面三人各自为了救人进入俄罗斯。', read: true, notes: [] },
        { kind: '正卷', name: '第三次世界大战篇（3）', date: '', links: [], intro: '三条线在伊丽莎莉娜独立国同盟汇合，与菲亚玛决战，旧约就此结束。', read: true, notes: [] },
        { kind: 'SP', name: 'SS 第1卷 · 0930后日谈', date: '', links: [], intro: '事件过后，一方通行加入暗部组织「Group」，接下上层派来的任务。', read: true, notes: [] },
        { kind: 'SP', name: 'SS 第2卷 · 短篇集', date: '', links: [], intro: '收录发生在不同季节的多段故事，围绕「原石」的争夺。', read: false, notes: [] },
        { kind: 'SP', name: '某魔法的禁书目录SP', date: '', links: [], intro: '2011年短篇集，收录史提尔篇、马克篇、上条当麻篇和初春饰利篇。', read: false, notes: [] },
      ],
    },
    {
      id: 'src-index-new-testament',
      seriesName: '魔法禁书目录/新约',
      type: '轻小说',
      title: '新约 魔法禁书目录（正篇轻小说）',
      status: '已完结',
      unit: '卷',
      watched: 22,
      total: 22,
      url: '',
      links: [{ label: '轻小说文库', url: 'https://www.wenku8.net' }],
      note: '大系列「魔法禁书目录」下的子系列示例：与「旧约」同属一个大系列，各自单独统计',
      volumes: [
        { kind: '正卷', name: '亚得里亚海女王篇（新约开篇）', date: '', links: [], intro: '新约开篇，世界观与人物关系迎来重大转折。', read: true, notes: [] },
        { kind: '正卷', name: '第二次能力开发篇', date: '', links: [], intro: '', read: true, notes: [] },
      ],
    },
    {
      id: 'src-railgun-manga',
      seriesName: '魔禁/超炮宇宙',
      type: '漫画',
      title: '魔法禁书目录（正篇漫画版）',
      status: '连载中',
      unit: '话',
      watched: 165,
      total: 196,
      url: '',
      note: '正篇漫画改编版（跳过了小说第2卷与第4卷剧情）',
    },
    {
      id: 'src-railgun-game',
      seriesName: '魔禁/超炮宇宙',
      type: '游戏',
      title: '某科学的超电磁炮（PSP 游戏）',
      status: '已完结',
      unit: '作',
      watched: 0,
      total: 1,
      url: '',
      links: [],
      note: '游戏原作示例：番剧也可改编自游戏或真人影视剧',
    },
    {
      id: 'src-frieren-manga',
      seriesName: '葬送的芙莉莲',
      type: '漫画',
      title: '葬送的芙莉莲（系列正篇漫画）',
      status: '连载中',
      unit: '话',
      watched: 105,
      total: 138,
      url: '',
      note: '依附于《葬送的芙莉莲》整个系列，第1季改编第1~60话，第2季接续第61话起',
    },
  ];
}

export function getDefaultCalendarEvents(): CalendarEvent[] {
  return [
    { id: 'cal-demo-1', date: formatDate(new Date()), time: '20:00', title: '官方直播：新番发布会', note: '关注新季度公布信息', kind: '活动' },
    { id: 'cal-demo-2', date: formatDate(addDays(new Date(), 3)), time: '', title: '魔禁周边预售截止', note: '', kind: '周边' },
  ];
}

export function getDefaultPureMangaList(): PureMangaItem[] {
  return [];
}

export function getDefaultPureAsmrList(): PureAsmrItem[] {
  return [];
}

export function getDefaultAnimeList(): AnimeItem[] {
  const now = Date.now();
  return [
    {
      id: 'demo-railgun-main1',
      seriesName: '魔禁/超炮宇宙',
      entryKind: 'main',
      mediaFormat: 'anime',
      parentAnimeId: '',
      storyOrder: 1,
      seriesPartLabel: '正传·魔禁第1季',
      storyTimelineDesc: '正传主线起点（学园都市7月~9月）',
      spinoffRelationType: 'parallel',
      spinoffAnchorNote: '',
      adaptations: [
        { sourceId: 'src-railgun-novel', sourceType: '轻小说', sourceTitle: '魔法禁书目录（旧约·正篇轻小说）', unit: '卷', rangeText: '第1~6卷', isDiscontinuous: false, note: '每卷约3~4集', adaptedVolumes: [0, 1, 2, 3, 4, 5] },
        { sourceId: 'src-railgun-manga', sourceType: '漫画', sourceTitle: '魔法禁书目录（正篇漫画版）', unit: '话', rangeText: '第1~26话, 第41~56话', isDiscontinuous: true, note: '漫画跳过吸血杀手与天使坠落篇，故对应话数不连续' },
      ],
      title: '魔法禁书目录 第一季',
      status: '已看完',
      isCompleted: true,
      completedYear: '2008',
      completedMonth: '10',
      startDate: '',
      regularAirTime: '23:00',
      premiereDelay: 0,
      premiereAirTime: '',
      cycle: 7,
      startEp: 1,
      totalEp: 24,
      watchedEp: 24,
      targetEp: 24,
      extraEpisodes: [],
      specialUpdates: [],
      hiatuses: [],
      links: [{ label: 'B站', url: 'https://bilibili.com' }],
      notes: ['正传第1部：小说与漫画均依附于系列，点击改编标签可直达系列原作'],
      voiceActors: ['阿部敦', '井口裕香', '佐藤利奈'],
      updatedAt: now - 6000,
    },
    {
      id: 'demo-railgun-spinoff1',
      seriesName: '魔禁/超炮宇宙',
      entryKind: 'spinoff',
      mediaFormat: 'anime',
      parentAnimeId: 'demo-railgun-main1',
      storyOrder: 1.5,
      seriesPartLabel: '主力一级外传·超电磁炮',
      storyTimelineDesc: '衍生自正传《魔法禁书目录》，以御坂美琴与常盘台中学为主角，人气极高',
      spinoffRelationType: 'parallel',
      spinoffAnchorNote: '建议看完正传第1季后观看，本作自身又衍生出多部配角二次外传',
      adaptations: [],
      title: '某科学的超电磁炮',
      status: '养肥中',
      isCompleted: true,
      completedYear: '2009',
      completedMonth: '10',
      startDate: '',
      regularAirTime: '23:00',
      premiereDelay: 0,
      premiereAirTime: '',
      cycle: 7,
      startEp: 1,
      totalEp: 24,
      watchedEp: 24,
      targetEp: 24,
      extraEpisodes: [
        { type: 'OVA', epNo: 'OVA 1', title: '御坂美琴现在备受瞩目', airDate: '2010-10-29', count: 1, airedCount: 1, watched: 1 },
        { type: 'SP', epNo: 'SP 1~2', title: 'MMR 神秘学调查', airDate: '2010-05-28', count: 2, airedCount: 2, watched: 1 },
      ],
      specialUpdates: [],
      hiatuses: [],
      links: [{ label: 'B站', url: 'https://bilibili.com' }],
      notes: ['主力一级外传，下挂多部配角「外传的外传」'],
      voiceActors: ['佐藤利奈', '新井里美', '丰崎爱生', '伊藤加奈惠'],
      updatedAt: now - 5000,
    },
    {
      id: 'demo-railgun-subspinoff-anime',
      seriesName: '魔禁/超炮宇宙',
      entryKind: 'sub_spinoff',
      mediaFormat: 'anime',
      parentAnimeId: 'demo-railgun-spinoff1',
      storyOrder: 1.52,
      seriesPartLabel: '外传的外传·一方通行（已动画化）',
      storyTimelineDesc: '衍生自主力外传《某科学的超电磁炮》，聚焦一方通行与最后之作',
      spinoffRelationType: 'sequel_to_spinoff',
      spinoffAnchorNote: '由主力外传《超电磁炮》衍生出的二次外传（已动画化）',
      adaptations: [],
      title: '某科学的一方通行',
      status: '养肥中',
      isCompleted: true,
      completedYear: '2019',
      completedMonth: '07',
      startDate: '',
      regularAirTime: '23:00',
      premiereDelay: 0,
      premiereAirTime: '',
      cycle: 7,
      startEp: 1,
      totalEp: 12,
      watchedEp: 8,
      targetEp: 12,
      extraEpisodes: [{ type: 'OAD', epNo: 'OAD 1', title: '学园都市特别篇', airDate: '2019-11-27', count: 1, airedCount: 1, watched: 0 }],
      specialUpdates: [],
      hiatuses: [],
      links: [{ label: 'B站', url: 'https://bilibili.com' }],
      notes: ['已动画化的「外传的外传」'],
      updatedAt: now - 4500,
    },
    {
      id: 'demo-railgun-subspinoff-manga',
      seriesName: '魔禁/超炮宇宙',
      entryKind: 'sub_spinoff',
      mediaFormat: 'manga_only',
      parentAnimeId: 'demo-railgun-spinoff1',
      storyOrder: 1.54,
      seriesPartLabel: '外传的外传·心理掌握（纯漫画）',
      storyTimelineDesc: '衍生自主力外传《某科学的超电磁炮》，聚焦配角食蜂操祈与常盘台派阀秘辛',
      spinoffRelationType: 'parallel',
      spinoffAnchorNote: '主力外传《超电磁炮》高人气配角衍生外传，目前仅连载漫画版',
      litSerialStatus: '连载中',
      litUnit: '话',
      litWatchedCount: 28,
      litTotalCount: 36,
      litPublishYear: '2021',
      adaptations: [],
      title: '某科学的心理掌握（食蜂操祈外传）',
      status: '养肥中',
      isCompleted: false,
      startDate: '',
      regularAirTime: '23:00',
      premiereDelay: 0,
      premiereAirTime: '',
      cycle: 7,
      startEp: 1,
      totalEp: 1,
      watchedEp: 0,
      targetEp: 1,
      extraEpisodes: [],
      specialUpdates: [],
      hiatuses: [],
      links: [{ label: '漫画连载页', url: 'https://comic-walker.com' }],
      notes: ['纯漫画载体「外传的外传」，支持直接 +1话 打卡阅读进度'],
      updatedAt: now - 4200,
    },
    {
      id: 'demo-railgun-subspinoff-novel',
      seriesName: '魔禁/超炮宇宙',
      entryKind: 'sub_spinoff',
      mediaFormat: 'novel_only',
      parentAnimeId: 'demo-railgun-spinoff1',
      storyOrder: 1.56,
      seriesPartLabel: '外传的外传·暗部少女（纯小说）',
      storyTimelineDesc: '衍生自主力外传《某科学的超电磁炮》，聚焦配角麦野沈利与道具（ITEM）小队',
      spinoffRelationType: 'prequel',
      spinoffAnchorNote: '主力外传《超电磁炮》高人气配角衍生外传，目前仅出版轻小说',
      litSerialStatus: '连载中',
      litUnit: '卷',
      litWatchedCount: 2,
      litTotalCount: 4,
      litPublishYear: '2023',
      litVolumes: ['ITEM 结成', '暗部抗争'],
      adaptations: [],
      title: '某暗部的少女共栖（ITEM外传小说）',
      status: '养肥中',
      isCompleted: false,
      startDate: '',
      regularAirTime: '23:00',
      premiereDelay: 0,
      premiereAirTime: '',
      cycle: 7,
      startEp: 1,
      totalEp: 1,
      watchedEp: 0,
      targetEp: 1,
      extraEpisodes: [],
      specialUpdates: [],
      hiatuses: [],
      links: [{ label: '轻小说阅读', url: 'https://www.wenku8.net' }],
      notes: ['纯轻小说载体「外传的外传」，挂载在主力外传《超电磁炮》名下'],
      updatedAt: now - 4000,
    },
    {
      id: 'demo-railgun-subspinoff-mixed',
      seriesName: '魔禁/超炮宇宙',
      entryKind: 'spinoff',
      mediaFormat: 'novel_manga',
      parentAnimeId: 'demo-railgun-main1',
      storyOrder: 1.6,
      seriesPartLabel: '一级外传·小说+漫画并行（未动画化示例）',
      storyTimelineDesc: '同时出版轻小说与漫画版的外传，尚未动画化',
      spinoffRelationType: 'standalone',
      spinoffAnchorNote: '小说与漫画分别记录阅读进度',
      litSerialStatus: '已完结',
      litUnit: '卷',
      litWatchedCount: 3,
      litTotalCount: 5,
      litMangaSerialStatus: '连载中',
      litMangaUnit: '话',
      litMangaWatchedCount: 12,
      litMangaTotalCount: 20,
      litPublishYear: '2022',
      adaptations: [],
      title: '某魔术的外传物语（小说+漫画示例）',
      status: '养肥中',
      isCompleted: false,
      startDate: '',
      regularAirTime: '23:00',
      premiereDelay: 0,
      premiereAirTime: '',
      cycle: 7,
      startEp: 1,
      totalEp: 1,
      watchedEp: 0,
      targetEp: 1,
      extraEpisodes: [],
      specialUpdates: [],
      hiatuses: [],
      links: [],
      notes: ['示例：既有轻小说也有漫画，两条阅读进度独立打卡'],
      updatedAt: now - 3000,
    },
    {
      id: 'demo-index-movie',
      seriesName: '魔禁/超炮宇宙',
      entryKind: 'movie',
      mediaFormat: 'anime',
      parentAnimeId: 'demo-railgun-main1',
      storyOrder: 1.3,
      seriesPartLabel: '剧场版',
      storyTimelineDesc: '原创剧情，发生在第二季期间',
      spinoffRelationType: 'interquel',
      spinoffAnchorNote: '建议看完正传第1季后观看',
      adaptations: [],
      title: '剧场版 魔法禁书目录 恩迪米昂的奇迹',
      status: '已看完',
      isCompleted: true,
      completedYear: '2013',
      completedMonth: '02',
      startDate: '',
      regularAirTime: '23:00',
      premiereDelay: 0,
      premiereAirTime: '',
      cycle: 7,
      startEp: 1,
      totalEp: 1,
      watchedEp: 1,
      targetEp: 1,
      extraEpisodes: [],
      specialUpdates: [],
      hiatuses: [],
      links: [],
      notes: ['剧场版示例：可挂靠在某部正传或外传下'],
      updatedAt: now - 5500,
    },
    {
      id: 'demo-frieren',
      seriesName: '葬送的芙莉莲',
      entryKind: 'main',
      mediaFormat: 'anime',
      parentAnimeId: '',
      storyOrder: 2,
      seriesPartLabel: '正传·第2季（示例）',
      storyTimelineDesc: '接续第1季北部高原旅程',
      spinoffRelationType: 'parallel',
      spinoffAnchorNote: '',
      adaptations: [
        { sourceId: 'src-frieren-manga', sourceType: '漫画', sourceTitle: '葬送的芙莉莲（系列正篇漫画）', unit: '话', rangeText: '第61~75话', isDiscontinuous: false, note: '假设对应首段改编示例，点击跳转系列漫画', partIdx: 0 },
        { sourceId: 'src-frieren-manga', sourceType: '漫画', sourceTitle: '葬送的芙莉莲（系列正篇漫画）', unit: '话', rangeText: '第90~92话', isDiscontinuous: true, note: '假设对应后半段改编示例', partIdx: 1 },
      ],
      title: '葬送的芙莉莲（养肥达标预测示例）',
      status: '养肥中',
      isCompleted: false,
      startDate: '2026-10-08',
      regularAirTime: '22:00',
      premiereDelay: 0,
      premiereAirTime: '21:30',
      cycle: 7,
      startEp: 29,
      totalEp: 18,
      firstSegWatchedEp: 2,
      watchedEp: 2,
      targetEp: 8,
      extraEpisodes: [
        { type: 'SP', epNo: 'SP 1~2', title: '新春特别篇', airDate: '2026-11-01', count: 2, airedCount: 2, watched: 1 },
        { type: 'OVA', epNo: 'OVA 1', title: '北方旅途秘闻', airDate: '2027-01-15', count: 1, airedCount: 0, watched: 0 },
      ],
      specialUpdates: [{ kind: 'regular_multi', fromEp: 29, epCount: 2, customDate: '', customTime: '', reason: '首播第29、30集两集连播' }],
      seasonParts: [
        {
          fromEp: 35,
          epCount: 6,
          watchedCount: 3,
          label: '后半段',
          startDate: '2027-01-10',
          airTime: '22:30',
          cycle: 7,
          links: [{ label: 'B站·后半段', url: 'https://bilibili.com' }],
        },
        {
          unknownEpCount: true,
          fromEp: 0,
          epCount: 0,
          watchedCount: 0,
          cycle: 7,
          label: '第3季',
          startDate: '',
          airTime: '',
          links: [{ label: '官方公告', url: 'https://www.frieren-anime.jp' }],
        },
      ],
      hiatuses: [],
      links: [{ label: 'B站', url: 'https://bilibili.com' }],
      notes: ['系列原作依附于系列，点击上方改编区间可直接跳转至对应系列漫画'],
      voiceActors: ['种崎敦美', '市之濑加那', '小林千晃'],
      updatedAt: now - 1000,
    },
  ];
}

let idbPromise: Promise<IDBDatabase | null> | null = null;
function openIdb(): Promise<IDBDatabase | null> {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

export function idbPut(key: string, val: string): Promise<boolean> {
  return openIdb().then(
    (db) =>
      new Promise((res) => {
        if (!db) return res(false);
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(val, key);
          tx.oncomplete = () => res(true);
          tx.onerror = () => res(false);
        } catch {
          res(false);
        }
      })
  );
}

export function idbGet(key: string): Promise<string | null> {
  return openIdb().then(
    (db) =>
      new Promise((res) => {
        if (!db) return res(null);
        try {
          const r = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
          r.onsuccess = () => res((r.result as string) || null);
          r.onerror = () => res(null);
        } catch {
          res(null);
        }
      })
  );
}

export function loadInitialStore(): TrackerStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.animeList)) {
        const mig = migrateVolumesToReadFlags(Array.isArray(parsed.seriesSources) ? parsed.seriesSources : []);
        return {
          animeList: parsed.animeList,
          seriesSources: mig.sources,
          calendarEvents: Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [],
          pureMangaList: Array.isArray(parsed.pureMangaList) ? parsed.pureMangaList : [],
          pureAsmrList: Array.isArray(parsed.pureAsmrList) ? parsed.pureAsmrList : [],
          savedAt: parsed.savedAt,
        };
      }
    }
    for (const key of LEGACY_KEYS) {
      const oldRaw = localStorage.getItem(key);
      if (oldRaw) {
        const oldArr = JSON.parse(oldRaw);
        if (Array.isArray(oldArr)) {
          const migratedSources: SeriesSource[] = [];
          const seenSrcKey = new Set<string>();
          oldArr.forEach((a: AnimeItem) => {
            if (Array.isArray(a.sourceWorks)) {
              a.sourceWorks.forEach((sw, idx) => {
                const sName = (a.seriesName || a.title || '未归类系列').trim();
                const k = `${sName}::${sw.type}::${sw.title}`;
                if (!seenSrcKey.has(k) && sw.title) {
                  seenSrcKey.add(k);
                  migratedSources.push({
                    id: `src-mig-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
                    seriesName: sName,
                    type: sw.type || '漫画',
                    title: sw.title,
                    status: sw.status || '连载中',
                    unit: sw.unit || (sw.type === '轻小说' || sw.type === '小说' ? '卷' : '话'),
                    watched: Number(sw.watched) || 0,
                    total: Number(sw.total) || 0,
                    url: sw.url || '',
                    note: '',
                  });
                }
              });
            }
          });
          return {
            animeList: oldArr,
            seriesSources: migratedSources,
            calendarEvents: [],
            pureMangaList: [],
            pureAsmrList: [],
          };
        }
      }
    }
  } catch {
    // fallback to defaults
  }
  return {
    animeList: getDefaultAnimeList(),
    seriesSources: getDefaultSeriesSources(),
    calendarEvents: getDefaultCalendarEvents(),
    pureMangaList: getDefaultPureMangaList(),
    pureAsmrList: getDefaultPureAsmrList(),
  };
}

let pendingWriteTimer: number | null = null;
let pendingWritePayload: TrackerStore | null = null;
let pendingQuotaCb: (() => void) | undefined;

export function writeStoreNow(payload: TrackerStore, onQuotaWarning?: () => void): void {
  if (pendingWriteTimer !== null) {
    window.clearTimeout(pendingWriteTimer);
    pendingWriteTimer = null;
  }
  pendingWritePayload = null;
  pendingQuotaCb = undefined;

  const full: TrackerStore = { ...payload, savedAt: Date.now() };
  let json: string;
  try {
    json = JSON.stringify(full);
  } catch {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, json);
  } catch {
    try {
      localStorage.setItem(`${STORAGE_KEY}_meta`, JSON.stringify({ savedAt: full.savedAt, inIdbOnly: true }));
    } catch {
      // ignore
    }
    onQuotaWarning?.();
  }
  void idbPut(STORAGE_KEY, json);
  const invoke = getTauriInvoke();
  if (invoke) {
    void invoke('cmd_save_data', { json }).catch(() => {});
  }
}

export function scheduleWriteStore(payload: TrackerStore, delayMs = 320, onQuotaWarning?: () => void): void {
  pendingWritePayload = payload;
  pendingQuotaCb = onQuotaWarning;
  if (pendingWriteTimer !== null) {
    window.clearTimeout(pendingWriteTimer);
  }
  pendingWriteTimer = window.setTimeout(() => {
    pendingWriteTimer = null;
    const toWrite = pendingWritePayload;
    const cb = pendingQuotaCb;
    pendingWritePayload = null;
    pendingQuotaCb = undefined;
    if (toWrite) writeStoreNow(toWrite, cb);
  }, delayMs);
}

export function flushPendingStoreWrite(): void {
  if (pendingWriteTimer !== null) {
    window.clearTimeout(pendingWriteTimer);
    pendingWriteTimer = null;
  }
  if (pendingWritePayload) {
    const toWrite = pendingWritePayload;
    const cb = pendingQuotaCb;
    pendingWritePayload = null;
    pendingQuotaCb = undefined;
    writeStoreNow(toWrite, cb);
  }
}

export async function flushAndPersistStoreToDisk(snapshot?: TrackerStore): Promise<void> {
  if (snapshot) {
    writeStoreNow(snapshot);
  } else {
    flushPendingStoreWrite();
  }
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    let json = '';
    if (snapshot) {
      json = JSON.stringify({ ...snapshot, savedAt: Date.now() });
    } else {
      json = localStorage.getItem(STORAGE_KEY) || '';
    }
    if (json) {
      await invoke('cmd_save_data', { json });
    }
  } catch {
    // ignore disk flush error
  }
}

export async function wipeAllDataStorage(): Promise<void> {
  const emptyPayload = JSON.stringify({
    animeList: [],
    seriesSources: [],
    calendarEvents: [],
    pureMangaList: [],
    pureAsmrList: [],
    savedAt: Date.now() + 60000,
  });
  try {
    localStorage.clear();
    localStorage.setItem(STORAGE_KEY, emptyPayload);
  } catch {
    // ignore
  }
  if (window.indexedDB) {
    await new Promise<void>((resolve) => {
      try {
        const req = indexedDB.deleteDatabase(IDB_NAME);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  await clearAllLocalCovers();
  const invoke = getTauriInvoke();
  if (invoke) {
    await invoke('cmd_wipe_all_disk_data');
  }
}
