const test = require('node:test');
const assert = require('node:assert');
const Engine = require('../content/engine.js');

test('cleanTitle 去除星号/题号/题型与分值后缀/空白/nbsp', () => {
  assert.strictEqual(Engine.cleanTitle('* 1.您对本课程的总体评价 (单选题)'), '您对本课程的总体评价');
  assert.strictEqual(Engine.cleanTitle('9.您对助教的工作总体评价 （没有助教的课程此题无需作答） (单选题)'),
    '您对助教的工作总体评价（没有助教的课程此题无需作答）');
  assert.strictEqual(Engine.cleanTitle('* 12、多选示例 (多选题)'), '多选示例');
  assert.strictEqual(Engine.cleanTitle('* 1.教学目标明确 (单选题10分) 教学内容'), '教学目标明确教学内容');
  assert.strictEqual(Engine.cleanTitle('* 5思路清晰，表达清楚 (单选题10分) 教学水平'), '思路清晰，表达清楚教学水平');
  assert.strictEqual(Engine.cleanTitle('2026年课程评价 (单选题)'), '2026年课程评价');
  assert.strictEqual(Engine.cleanTitle('  '), '');
});

const Q = (over) => Object.assign({ id: 'q0', title: '', required: true, type: 'single', options: ['非常好', '好', '一般', '差'] }, over);
const RS = (over) => Object.assign({ rules: [], unmatchedStrategy: 'highlight' }, over);

test('best 策略选最高档选项', () => {
  const [r] = Engine.resolveAnswers([Q({})], RS({ unmatchedStrategy: 'best' }));
  assert.deepStrictEqual(r.optionIndexes, [0]);
});

test('best 词表按档位排序而非选项顺序', () => {
  const [r] = Engine.resolveAnswers([Q({ options: ['差', '一般', '非常满意', '好'] })], RS({ unmatchedStrategy: 'best' }));
  assert.deepStrictEqual(r.optionIndexes, [2]);
});

test('best 词表无命中时不猜测首项', () => {
  const [r] = Engine.resolveAnswers([Q({ options: ['5分', '3分', '1分'] })], RS({ unmatchedStrategy: 'best' }));
  assert.deepStrictEqual(r.optionIndexes, []);
  assert.strictEqual(Engine.bestOptionIndex(['5分', '3分', '1分']), -1);
  assert.strictEqual(Engine.bestOptionIndex([]), -1);
});

test('规则 titleIncludes 命中优先于未匹配策略', () => {
  const rs = RS({ rules: [{ id: 'r1', enabled: true, match: { titleIncludes: ['难度'] }, action: { strategy: 'contains', keyword: '适中' } }] });
  const [r] = Engine.resolveAnswers([Q({ title: '您认为本课程的难度', options: ['偏难', '适中', '偏易'] })], rs);
  assert.strictEqual(r.matchedRuleId, 'r1');
  assert.deepStrictEqual(r.optionIndexes, [1]);
});

test('未匹配且 unmatchedStrategy=highlight 时不选', () => {
  const [r] = Engine.resolveAnswers([Q({})], RS());
  assert.deepStrictEqual(r.optionIndexes, []);
  assert.strictEqual(r.matchedRuleId, null);
});

test('多选题 contains 可选多个，单选题 contains 只取首个且支持英文逗号备选词', () => {
  const rule = { id: 'r2', enabled: true, match: { titleIncludes: ['方面'] }, action: { strategy: 'contains', keyword: '好' } };
  const rs = RS({ rules: [rule] });
  const [multi] = Engine.resolveAnswers([Q({ type: 'multi', title: '哪些方面好', options: ['好', '很好', '差'] })], rs);
  assert.deepStrictEqual(multi.optionIndexes, [0, 1]);
  const [single] = Engine.resolveAnswers([Q({ type: 'single', title: '哪些方面好', options: ['好', '很好', '差'] })], rs);
  assert.deepStrictEqual(single.optionIndexes, [0]);
  const multiKw = RS({ rules: [{ id: 'r3', enabled: true, match: { titleIncludes: ['难度'] }, action: { strategy: 'contains', keyword: '适中,适合' } }] });
  const [midterm] = Engine.resolveAnswers([Q({ title: '课程难度', options: ['过难', '适中', '过简单'] })], multiKw);
  const [final] = Engine.resolveAnswers([Q({ title: '课程难度', options: ['非常难', '有点难', '适合', '有点简单', '非常简单'] })], multiKw);
  assert.deepStrictEqual(midterm.optionIndexes, [1]);
  assert.deepStrictEqual(final.optionIndexes, [2]);
});

test('disabled 规则不生效；skip 策略不选', () => {
  const rs = RS({ rules: [
    { id: 'off', enabled: false, match: { titleIncludes: ['总体'] }, action: { strategy: 'best' } },
    { id: 'skip', enabled: true, match: { titleIncludes: ['总体'] }, action: { strategy: 'skip' } }
  ]});
  const [r] = Engine.resolveAnswers([Q({ title: '总体评价' })], rs);
  assert.strictEqual(r.matchedRuleId, 'skip');
  assert.deepStrictEqual(r.optionIndexes, []);
});

test('text 题 fillText 产生 textValue，否则为空', () => {
  const rs = RS({ rules: [{ id: 't1', enabled: true, match: { titleIncludes: ['意见'] }, action: { strategy: 'fillText', text: '无' } }] });
  const [r] = Engine.resolveAnswers([Q({ type: 'text', title: '您的具体意见或建议', options: [] })], rs);
  assert.strictEqual(r.textValue, '无');
  const [r2] = Engine.resolveAnswers([Q({ id: 'q1', type: 'text', title: '其他', options: [] })], RS());
  assert.strictEqual(r2.textValue, null);
});

test('best 优先精确匹配，避免差评在最前时误选（不满意/满意）', () => {
  const [r] = Engine.resolveAnswers([Q({ options: ['不满意', '满意'] })], RS({ unmatchedStrategy: 'best' }));
  assert.deepStrictEqual(r.optionIndexes, [1]);
});

test('带选项前缀时，否定评价不能因包含满意/好而提升档位', () => {
  assert.strictEqual(Engine.bestOptionIndex(['A.不满意', 'B.满意']), 1);
  assert.strictEqual(Engine.bestOptionIndex(['A.非常不好', 'B.比较好']), 1);
  assert.strictEqual(Engine.bestOptionIndex(['一般', 'A.非常满意']), 1);
  assert.strictEqual(Engine.bestOptionIndex(['不太好', '比较好']), 1);
});

test('整词评价词（会/全部）仅精确匹配，避免误伤普通选项词', () => {
  assert.strictEqual(Engine.bestOptionIndex(['会', '可能会', '不确定', '可能不会', '一定不会']), 0);
  assert.strictEqual(Engine.bestOptionIndex(['A. 全部', 'B. 多数', 'C. 偶尔', 'D. 从未']), 0);
  assert.strictEqual(Engine.bestOptionIndex(['社会实践', '体会深刻', '全部门协作']), -1);
  assert.strictEqual(Engine.bestOptionIndex(['可能不会', '一定不会']), -1);
  assert.strictEqual(Engine.bestOptionIndex(['非常认真', '认真', '一般', '较差', '很差']), 0);
  assert.strictEqual(Engine.bestOptionIndex(['非常充分', '充分', '一般', '较差', '很差']), 0);
  assert.strictEqual(Engine.bestOptionIndex(['非常扎实', '扎实', '一般', '较差', '很差']), 0);
  assert.strictEqual(Engine.bestOptionIndex(['非常清晰', '清晰', '一般', '较差', '很差']), 0);
});

test('未匹配自动选项仅作用于必答题，选答题保留人工决定', () => {
  const answers = Engine.resolveAnswers([Q({ required: false })], RS({ unmatchedStrategy: 'best' }));
  assert.deepStrictEqual(answers[0].optionIndexes, []);
});

// 只解析夹具中的题目 div、题干和选项 label，无浏览器或第三方依赖。
function fixtureQuestions(file = './fixtures/questions.json') {
  const questions = require(file);
  return questions.map((question, index) => ({
    ...question,
    id: 'fixture-' + index,
    title: Engine.cleanTitle(question.title),
    options: question.options.map(text => text.replace(/\s+/g, ''))
  }));
}

test('2026秋季期中12题模板覆盖9道必答，并准确填选助教、授课形式和时间', () => {
  const questions = fixtureQuestions();
  const answers = Engine.resolveAnswers(questions, Engine.DEFAULT_RULESET);
  assert.strictEqual(questions.length, 12);
  assert.strictEqual(questions.filter(q => q.required).length, 9);
  assert.strictEqual(answers.filter((answer, i) => questions[i].required && answer.optionIndexes.length > 0).length, 9);
  assert.deepStrictEqual(answers.map(answer => answer.optionIndexes), [[0], [1], [1], [1], [0], [3], [0], [3], [0], [0], [2], []]);
  assert.match(questions[9].options[answers[9].optionIndexes[0]], /^作业反馈/);
  assert.strictEqual(questions[7].options[answers[7].optionIndexes[0]], '师生交流');
  assert.strictEqual(questions[5].options[answers[5].optionIndexes[0]], 'PPT为主，板书为辅');
  assert.strictEqual(questions[10].options[answers[10].optionIndexes[0]], '2-3小时');
  assert.ok(answers.every(answer => answer.textValue === null));
});

test('2026秋季期末6套模板（理论/实验/体育/思政及助教）必答100%覆盖且选答留空', () => {
  const pack = require('./fixtures/questions-2026-fall-final.json');
  assert.strictEqual(pack.templates.length, 6);
  const byId = Object.fromEntries(pack.templates.map(tpl => [tpl.id, tpl]));

  for (const tpl of pack.templates) {
    const questions = tpl.questions.map((q, i) => ({
      ...q,
      id: `${tpl.id}-${i}`,
      title: Engine.cleanTitle(q.title),
      options: q.options.map(text => text.replace(/\s+/g, ''))
    }));
    const answers = Engine.resolveAnswers(questions, Engine.DEFAULT_RULESET);
    const requiredQuestions = questions.filter(q => q.required);
    const coveredRequired = answers.filter((a, i) => questions[i].required && a.optionIndexes.length > 0);
    assert.strictEqual(coveredRequired.length, requiredQuestions.length, `${tpl.name} 必答题应全部覆盖`);
    assert.ok(answers.every(a => a.textValue === null), `${tpl.name} 主观题应留空`);
  }

  // 校验具体特例答案：理论课教材/难度/时间/推荐度/整体评价
  const theoryQs = byId['theory-teacher'].questions.map((q, i) => ({ ...q, id: 't' + i, title: Engine.cleanTitle(q.title) }));
  const theoryAns = Engine.resolveAnswers(theoryQs, Engine.DEFAULT_RULESET);
  assert.strictEqual(theoryQs[2].options[theoryAns[2].optionIndexes[0]], '非常满意'); // 教材单列（不选“无教材”）
  assert.strictEqual(theoryQs[3].options[theoryAns[3].optionIndexes[0]], '适合');     // 课程难度
  assert.strictEqual(theoryQs[9].options[theoryAns[9].optionIndexes[0]], '2-3小时');  // 课外时间
  assert.strictEqual(theoryQs[13].options[theoryAns[13].optionIndexes[0]], '会');     // 推荐度
  assert.strictEqual(theoryQs[14].options[theoryAns[14].optionIndexes[0]], '非常好'); // 整体评价

  // 体育课练习时间默认 1-2小时，区别于理论/实验/思政的 2-3小时
  const peQs = byId['pe-teacher'].questions.map((q, i) => ({ ...q, id: 'p' + i, title: Engine.cleanTitle(q.title) }));
  const peAns = Engine.resolveAnswers(peQs, Engine.DEFAULT_RULESET);
  assert.strictEqual(peQs[9].options[peAns[9].optionIndexes[0]], '1-2小时');

  // 思政课（含无点题号 Q5 和平台笔误选项 Q2）
  const polQs = byId['politics-teacher'].questions.map((q, i) => ({ ...q, id: 'pol' + i, title: Engine.cleanTitle(q.title) }));
  const polAns = Engine.resolveAnswers(polQs, Engine.DEFAULT_RULESET);
  assert.strictEqual(polQs[2].options[polAns[2].optionIndexes[0]], '适合');
  assert.strictEqual(polQs[8].options[polAns[8].optionIndexes[0]], '2-3小时');
  assert.strictEqual(polQs[12].options[polAns[12].optionIndexes[0]], '会');

  // 理论课助教：随堂听课选“全部”，其余选最高档
  const theoryTaQs = byId['theory-ta'].questions.map((q, i) => ({ ...q, id: 'tta' + i, title: Engine.cleanTitle(q.title) }));
  const theoryTaAns = Engine.resolveAnswers(theoryTaQs, Engine.DEFAULT_RULESET);
  assert.deepStrictEqual(
    theoryTaAns.slice(0, 6).map((a, i) => theoryTaQs[i].options[a.optionIndexes[0]]),
    ['全部', '非常认真', '非常充分', '非常扎实', '非常清晰', '优秀']
  );

  // 实验课助教：非大物实验（如模数电实验）选答题 Q2 留空不误填；大物实验助教自动填「非常认真」
  const labTaQs = byId['lab-ta'].questions.map((q, i) => ({ ...q, id: 'lta' + i, title: Engine.cleanTitle(q.title) }));
  const labTaAns = Engine.resolveAnswers(labTaQs, Engine.DEFAULT_RULESET, { courseName: '模拟与数字电路实验' });
  assert.deepStrictEqual(labTaAns[1].optionIndexes, [], '非大物实验助教选答题 Q2 应留空');
  assert.strictEqual(labTaQs[0].options[labTaAns[0].optionIndexes[0]], '非常充分');
  assert.strictEqual(labTaQs[6].options[labTaAns[6].optionIndexes[0]], '优秀');
  const physicsLabTaAns = Engine.resolveAnswers(labTaQs, Engine.DEFAULT_RULESET, { courseName: '大学物理-综合实验B' });
  assert.strictEqual(labTaQs[1].options[physicsLabTaAns[1].optionIndexes[0]], '非常认真', '大物实验助教 Q2 应填非常认真');
});

test('默认规则按题意匹配，题目重排和题号改变不影响模板', () => {
  const questions = fixtureQuestions().reverse().map((question, i) => ({ ...question, title: Engine.cleanTitle(`${i + 31}. ${question.title}`) }));
  const answers = Engine.resolveAnswers(questions, Engine.DEFAULT_RULESET);
  assert.deepStrictEqual(answers.map(answer => answer.optionIndexes), [[], [2], [0], [0], [3], [0], [3], [0], [1], [1], [1], [0]]);
});

test('助教改进优先于教师改进，主观题与无评价词新题不误填', () => {
  const questions = [
    Q({ title: '助教的工作应该在哪些方面调整（教师应该在哪些方面改进）', type: 'multi', options: ['师生交流', '作业反馈'] }),
    Q({ title: '您对未知新活动的看法', options: ['选项A', '选项B', '选项C'] }),
    Q({ title: '本课程的难度', options: ['难', '易'] }),
    Q({ title: '本课程总体评价', options: ['5分', '3分', '1分'] }),
    Q({ title: '您的具体意见或建议', type: 'text', options: [] })
  ];
  const answers = Engine.resolveAnswers(questions, Engine.DEFAULT_RULESET);
  assert.deepStrictEqual(answers.map(answer => answer.optionIndexes), [[1], [], [], [], []]);
  assert.strictEqual(answers[0].matchedRuleId, 'default-ta-improvement');
  assert.ok(answers.every(answer => answer.textValue === null));
});

test('默认最高档规则支持同义量表，其他模板不会猜测缺失目标选项', () => {
  const answers = Engine.resolveAnswers([
    Q({ title: '您对课程的总体评价', options: ['不满意', '一般', '非常满意'] }),
    Q({ title: '您认为本课程的讲义', options: ['差', '优秀', '合格'] }),
    Q({ title: '本课程的上课形式', options: ['纯PPT', '纯板书'] }),
    Q({ title: '每周课外时间', options: ['0-1小时', '1-2小时'] })
  ], Engine.DEFAULT_RULESET);
  assert.deepStrictEqual(answers.map(answer => answer.optionIndexes), [[2], [1], [], []]);
});

function oldDefaultV1() {
  return { rules: [{ id: 'r-random-saved-id', enabled: true, match: { titleIncludes: ['总体评价', '总体满意', '满意度'] }, action: { strategy: 'best' } }], unmatchedStrategy: 'highlight' };
}

function oldDefaultV12() {
  return {
    rules: [
      { id: 'r1', enabled: true, match: { titleIncludes: ['总体评价', '总体满意', '满意度'] }, action: { strategy: 'best' } },
      { id: 'r2', enabled: true, match: { titleIncludes: ['教材', '讲义'] }, action: { strategy: 'best' } },
      { id: 'r3', enabled: true, match: { titleIncludes: ['课程的难度', '课程难度', '难易程度', '课程的内容', '课程内容多少', '内容多少', '课程的进度', '课程进度', '教学进度'] }, action: { strategy: 'contains', keyword: '适中' } },
      { id: 'r4', enabled: true, match: { titleIncludes: ['上课形式', '授课形式'] }, action: { strategy: 'contains', keyword: 'PPT为主' } },
      { id: 'r5', enabled: true, match: { titleIncludes: ['助教的工作应该在哪些方面', '助教应该在哪些方面', '助教工作改进', '助教的改进', '助教改进'] }, action: { strategy: 'contains', keyword: '作业反馈' } },
      { id: 'r6', enabled: true, match: { titleIncludes: ['教师应该在哪些方面', '教师的工作应该在哪些方面', '教师工作改进', '教师的改进', '教师改进'] }, action: { strategy: 'contains', keyword: '师生交流' } },
      { id: 'r7', enabled: true, match: { titleIncludes: ['课外时间'] }, action: { strategy: 'contains', keyword: '1-2小时' } }
    ],
    unmatchedStrategy: 'highlight'
  };
}

function oldDefaultV130() {
  return {
    rules: [
      { id: 'r1', enabled: true, match: { titleIncludes: ['总体评价', '总体满意', '整体评价', '综合表现', '满意度'] }, action: { strategy: 'best' } },
      { id: 'r2', enabled: true, match: { titleIncludes: ['教材', '讲义'] }, action: { strategy: 'best' } },
      { id: 'r3', enabled: true, match: { titleIncludes: ['课程的难度', '课程难度', '实验内容难度', '课程内容难度', '难易程度', '课程的内容', '课程内容多少', '内容多少', '课程的进度', '课程进度', '教学进度'] }, action: { strategy: 'contains', keyword: '适中,适合' } },
      { id: 'r4', enabled: true, match: { titleIncludes: ['上课形式', '授课形式'] }, action: { strategy: 'contains', keyword: 'PPT为主' } },
      { id: 'r5', enabled: true, match: { titleIncludes: ['助教的工作应该在哪些方面', '助教应该在哪些方面', '助教工作改进', '助教的改进', '助教改进'] }, action: { strategy: 'contains', keyword: '作业反馈' } },
      { id: 'r6', enabled: true, match: { titleIncludes: ['教师应该在哪些方面', '教师的工作应该在哪些方面', '教师工作改进', '教师的改进', '教师改进'] }, action: { strategy: 'contains', keyword: '师生交流' } },
      { id: 'r7', enabled: true, match: { titleIncludes: ['练习的时间', '课外练习'] }, action: { strategy: 'contains', keyword: '1-2小时' } },
      { id: 'r8', enabled: true, match: { titleIncludes: ['课外时间', '课外每周', '学习投入'] }, action: { strategy: 'contains', keyword: '2-3小时' } }
    ],
    unmatchedStrategy: 'best'
  };
}

test('空存储和语义完全相同的 v1.0 / v1.2 / v1.3.0 旧版默认自动升级，不依赖旧随机ID且不修改存储对象', () => {
  assert.strictEqual(Engine.getRuleset(null), Engine.DEFAULT_RULESET);
  assert.strictEqual(Engine.getRuleset(undefined), Engine.DEFAULT_RULESET);
  for (const original of [oldDefaultV1(), oldDefaultV12(), oldDefaultV130()]) {
    const before = structuredClone(original);
    assert.strictEqual(Engine.getRuleset(original), Engine.DEFAULT_RULESET);
    assert.deepStrictEqual(original, before);
  }
  const reordered = oldDefaultV1();
  reordered.rules[0].match.titleIncludes = ['满意度', '总体评价', '总体满意', '满意度'];
  assert.strictEqual(Engine.getRuleset(reordered), Engine.DEFAULT_RULESET);
});

test('清空规则和修改过的关键词、动作、开关或未匹配策略全部保留不覆盖', () => {
  const changes = [
    stored => { stored.rules = []; },
    stored => { stored.rules.push({ id: 'custom', enabled: true, match: { titleIncludes: ['难度'] }, action: { strategy: 'contains', keyword: '偏难' } }); },
    stored => { stored.rules[0].enabled = false; },
    stored => { stored.rules[0].match.titleIncludes = ['总体评价']; },
    stored => { stored.rules[0].match.titleIncludes.push('教材'); },
    stored => { stored.rules[0].action = { strategy: 'contains', keyword: '满意' }; },
    stored => { stored.unmatchedStrategy = stored.unmatchedStrategy === 'best' ? 'highlight' : 'best'; },
    stored => { stored.rules[0].match.titleExcludes = ['助教']; }
  ];
  for (const change of changes) {
    for (const factory of [oldDefaultV1, oldDefaultV12, oldDefaultV130]) {
      const stored = factory();
      change(stored);
      const before = structuredClone(stored);
      assert.strictEqual(Engine.getRuleset(stored), stored);
      assert.deepStrictEqual(stored, before);
    }
  }
});
