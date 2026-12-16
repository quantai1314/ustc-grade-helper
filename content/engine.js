// 纯逻辑模块：不访问 DOM，可被 content script 与 Node 测试共用。
// 已实测适配测评批次：
// - 2026-10：2026秋季学期学生期中评价（12题通用问卷）
// - 2026-12：2026秋季学期学生期末评教（理论课/实验课/体育课/思政课 + 理论课助教/实验课助教，共6套问卷）
(function (global) {
  'use strict';

  // 按档位从高到低排列；单字/易误伤词（会、全部等）通过 EXACT_BEST_WORDS 仅整词匹配。
  const BEST_WORDS = [
    '非常满意', '非常好', '很满意', '很好', '优秀', '非常同意', '完全符合', '非常符合', '很符合',
    '非常认真', '非常充分', '非常扎实', '非常清晰',
    '满意', '好', '比较满意', '较满意', '比较好', '较好', '良好', '同意', '比较符合', '较符合', '符合',
    '认真', '充分', '扎实', '清晰',
    '一般', '中等', '合格',
    '不太满意', '不满意', '不太好', '不好', '不同意', '不符合', '较差', '差',
    '非常不满意', '非常不好', '非常不同意', '非常不符合', '完全不符合', '非常差', '很差'
  ];

  // 去除选项前缀标号（如 A. / 1、）后整词匹配的评价词，避免“社会”“体会”等误命中“会”。
  const EXACT_BEST_WORDS = new Map([
    ['会', 0],
    ['全部', 0],
    ['可能会', 13],
    ['多数', 13]
  ]);

  function cleanTitle(raw) {
    let s = String(raw || '').replace(/\u00a0/g, ' ');
    s = s.replace(/\s+/g, '');
    if (s[0] === '*') s = s.slice(1);
    s = s.replace(/^\d+[.、．]/, '').replace(/^\d{1,2}(?=[\u4e00-\u9fa5])/, '');
    s = s.replace(/[(（](?:单选题|多选题|主观题|问答题|简答题|填空题)(?:\d+(?:\.\d+)?分)?[)）]/g, '');
    return s;
  }

  // 默认规则覆盖 2026秋季期中（12题）与 2026秋季期末（6套问卷）中的特例题；
  // 其余必答评分量表题由 unmatchedStrategy: 'best' 依据选项语义自动选最高档，选答题与未知选项结构留空。
  const DEFAULT_RULESET = {
    rules: [
      { id: 'default-overall', enabled: true, match: { titleIncludes: ['总体评价', '总体满意', '整体评价', '综合表现', '满意度'] }, action: { strategy: 'best' } },
      { id: 'default-materials', enabled: true, match: { titleIncludes: ['教材', '讲义'] }, action: { strategy: 'best' } },
      { id: 'default-balanced', enabled: true, match: { titleIncludes: ['课程的难度', '课程难度', '实验内容难度', '课程内容难度', '难易程度', '课程的内容', '课程内容多少', '内容多少', '课程的进度', '课程进度', '教学进度'] }, action: { strategy: 'contains', keyword: '适中,适合' } },
      { id: 'default-class-format', enabled: true, match: { titleIncludes: ['上课形式', '授课形式'] }, action: { strategy: 'contains', keyword: 'PPT为主' } },
      { id: 'default-ta-improvement', enabled: true, match: { titleIncludes: ['助教的工作应该在哪些方面', '助教应该在哪些方面', '助教工作改进', '助教的改进', '助教改进'] }, action: { strategy: 'contains', keyword: '作业反馈' } },
      { id: 'default-teacher-improvement', enabled: true, match: { titleIncludes: ['教师应该在哪些方面', '教师的工作应该在哪些方面', '教师工作改进', '教师的改进', '教师改进'] }, action: { strategy: 'contains', keyword: '师生交流' } },
      { id: 'default-physics-lab-ta-lecture', enabled: true, match: { titleIncludes: ['实验讲解'], courseIncludes: ['大学物理', '大物实验'] }, action: { strategy: 'best' } },
      { id: 'default-pe-weekly-time', enabled: true, match: { titleIncludes: ['练习的时间', '课外练习'] }, action: { strategy: 'contains', keyword: '1-2小时' } },
      { id: 'default-weekly-time', enabled: true, match: { titleIncludes: ['课外时间', '课外每周', '学习投入'] }, action: { strategy: 'contains', keyword: '2-3小时' } }
    ],
    unmatchedStrategy: 'best'
  };

  // 历史默认模板指纹：用于将未修改过的旧默认无缝升级到当前默认，自定义规则保持不覆盖。
  const LEGACY_DEFAULTS = [
    {
      unmatchedStrategy: 'highlight',
      rules: [
        { titleIncludes: ['总体评价', '总体满意', '满意度'], action: { strategy: 'best' } }
      ]
    },
    {
      unmatchedStrategy: 'highlight',
      rules: [
        { titleIncludes: ['总体评价', '总体满意', '满意度'], action: { strategy: 'best' } },
        { titleIncludes: ['教材', '讲义'], action: { strategy: 'best' } },
        { titleIncludes: ['课程的难度', '课程难度', '难易程度', '课程的内容', '课程内容多少', '内容多少', '课程的进度', '课程进度', '教学进度'], action: { strategy: 'contains', keyword: '适中' } },
        { titleIncludes: ['上课形式', '授课形式'], action: { strategy: 'contains', keyword: 'PPT为主' } },
        { titleIncludes: ['助教的工作应该在哪些方面', '助教应该在哪些方面', '助教工作改进', '助教的改进', '助教改进'], action: { strategy: 'contains', keyword: '作业反馈' } },
        { titleIncludes: ['教师应该在哪些方面', '教师的工作应该在哪些方面', '教师工作改进', '教师的改进', '教师改进'], action: { strategy: 'contains', keyword: '师生交流' } },
        { titleIncludes: ['课外时间'], action: { strategy: 'contains', keyword: '1-2小时' } }
      ]
    },
    {
      unmatchedStrategy: 'best',
      rules: [
        { titleIncludes: ['总体评价', '总体满意', '整体评价', '综合表现', '满意度'], action: { strategy: 'best' } },
        { titleIncludes: ['教材', '讲义'], action: { strategy: 'best' } },
        { titleIncludes: ['课程的难度', '课程难度', '实验内容难度', '课程内容难度', '难易程度', '课程的内容', '课程内容多少', '内容多少', '课程的进度', '课程进度', '教学进度'], action: { strategy: 'contains', keyword: '适中,适合' } },
        { titleIncludes: ['上课形式', '授课形式'], action: { strategy: 'contains', keyword: 'PPT为主' } },
        { titleIncludes: ['助教的工作应该在哪些方面', '助教应该在哪些方面', '助教工作改进', '助教的改进', '助教改进'], action: { strategy: 'contains', keyword: '作业反馈' } },
        { titleIncludes: ['教师应该在哪些方面', '教师的工作应该在哪些方面', '教师工作改进', '教师的改进', '教师改进'], action: { strategy: 'contains', keyword: '师生交流' } },
        { titleIncludes: ['练习的时间', '课外练习'], action: { strategy: 'contains', keyword: '1-2小时' } },
        { titleIncludes: ['课外时间', '课外每周', '学习投入'], action: { strategy: 'contains', keyword: '2-3小时' } }
      ]
    }
  ];

  function sameRule(storedRule, legacyRule) {
    if (!storedRule || (storedRule.enabled !== true && storedRule.enabled !== undefined)) return false;
    if (!Object.keys(storedRule).every(key => ['id', 'enabled', 'match', 'action'].includes(key))) return false;
    if (!storedRule.match || !Object.keys(storedRule.match).every(key => key === 'titleIncludes')) return false;
    const keywords = storedRule.match.titleIncludes;
    if (!Array.isArray(keywords) || new Set(keywords).size !== legacyRule.titleIncludes.length) return false;
    if (!keywords.every(word => legacyRule.titleIncludes.includes(word))) return false;
    const actionKeys = Object.keys(legacyRule.action);
    if (!storedRule.action || Object.keys(storedRule.action).length !== actionKeys.length) return false;
    return actionKeys.every(key => storedRule.action[key] === legacyRule.action[key]);
  }

  function isLegacyDefault(stored) {
    if (!stored || typeof stored !== 'object' || !Array.isArray(stored.rules)) return false;
    if (!Object.keys(stored).every(key => ['rules', 'unmatchedStrategy'].includes(key))) return false;
    return LEGACY_DEFAULTS.some(legacy =>
      stored.unmatchedStrategy === legacy.unmatchedStrategy &&
      stored.rules.length === legacy.rules.length &&
      stored.rules.every((rule, index) => sameRule(rule, legacy.rules[index]))
    );
  }

  function getRuleset(stored) {
    if (stored === null || stored === undefined) return DEFAULT_RULESET;
    // 旧编辑器保存时会重建随机 id，只比较旧默认的实际匹配和动作。
    return isLegacyDefault(stored) ? DEFAULT_RULESET : stored;
  }

  function matchRule(question, rules, context) {
    const courseName = String((context && context.courseName) || '');
    for (const rule of rules) {
      if (!rule || rule.enabled === false) continue;
      const kws = (rule.match && rule.match.titleIncludes) || [];
      const courseKws = (rule.match && rule.match.courseIncludes) || [];
      if (courseKws.length > 0 && !courseKws.some(k => courseName.includes(k))) continue;
      if (kws.length > 0 && kws.some(k => question.title.includes(k))) return rule;
    }
    return null;
  }

  function bestOptionIndex(options) {
    let best = -1;
    let bestRank = Infinity;
    options.forEach((text, index) => {
      const bare = String(text || '').replace(/^[A-Za-z0-9]+[.、．)）\s]+/, '').trim();
      if (EXACT_BEST_WORDS.has(bare)) {
        const rank = EXACT_BEST_WORDS.get(bare);
        if (rank < bestRank) { best = index; bestRank = rank; }
        return;
      }
      // 先识别最长的完整评价词，避免“不满意”被其中的“满意”覆盖。
      const words = BEST_WORDS.filter(word => text.includes(word))
        .sort((a, b) => b.length - a.length);
      if (!words.length) return;
      const word = words[0];
      const prefix = text.slice(0, text.indexOf(word));
      if (/[不没无]/.test(prefix)) return;
      const rank = BEST_WORDS.indexOf(word);
      if (rank < bestRank) { best = index; bestRank = rank; }
    });
    return best;
  }

  function resolveOne(question, rule, unmatchedStrategy) {
    const res = { questionId: question.id, matchedRuleId: rule ? rule.id : null, optionIndexes: [], textValue: null };
    if (question.type === 'text') {
      if (rule && rule.action.strategy === 'fillText' && rule.action.text) res.textValue = rule.action.text;
      return res;
    }
    let strategy = rule ? rule.action.strategy : (question.required && unmatchedStrategy === 'best' ? 'best' : 'skip');
    if (strategy === 'best') {
      const i = bestOptionIndex(question.options);
      if (i >= 0) res.optionIndexes.push(i);
    } else if (strategy === 'contains') {
      const kws = String((rule && rule.action.keyword) || '').split(',').map(s => s.trim()).filter(Boolean);
      if (question.type === 'single') {
        for (const kw of kws) {
          const i = question.options.findIndex(t => t.includes(kw));
          if (i >= 0) { res.optionIndexes.push(i); break; }
        }
      } else {
        question.options.forEach((t, i) => { if (kws.some(kw => t.includes(kw))) res.optionIndexes.push(i); });
      }
    }
    return res;
  }

  function resolveAnswers(questions, ruleset, context) {
    const rules = (ruleset && ruleset.rules) || [];
    const unmatched = (ruleset && ruleset.unmatchedStrategy) || 'highlight';
    return (questions || []).map(q => resolveOne(q, matchRule(q, rules, context), unmatched));
  }

  const Engine = { cleanTitle, DEFAULT_RULESET, BEST_WORDS, getRuleset, matchRule, bestOptionIndex, resolveAnswers };
  global.Engine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
