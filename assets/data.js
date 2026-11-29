/* ============================================================
 * 班级网站 · 内容配置（只改这一个文件）
 * ============================================================ */

const SITE = {
  school: "扬州中学",
  className: "英才D班",
  slogan: "吃什么？",

  // 站长昵称。留空则：第一个登录的账号自动成为站长。
  ownerName: "",
  // 管理员昵称列表
  admins: [],

  quotes: [
    "0就是道",
    "从一到无穷",
    "自信、挺拔、诚实"
  ],

  notices: [],
  homework: [],
  featured: [],

  // 额度：posts=每天内容条数，topics=每天话题数，comments=每天评论数，
  //      fileMB=单文件大小上限，filesPerPost=一条内容最多几个文件
  quotas: {
    user:  { posts: 5, topics: 5, comments: 20, fileMB: 2, filesPerPost: 6 },
    guest: { posts: 0, topics: 0, comments: 5,  fileMB: 0, filesPerPost: 0 }
  },

  // 默认头像（用户上传头像前使用）
  defaultAvatar: "🐥"
};
