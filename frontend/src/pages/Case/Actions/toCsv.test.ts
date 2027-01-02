import { describe, expect, it } from 'vitest';
import type { AnalysisCase } from '../../../api/cases';
import { caseOf, onMessage, snapshotOf } from '../../../case/fixtures';
import { buildDisposalPlan } from '../shared/disposalPlan';
import { caseWithout, judgedCase, reviewedOf, snapshotWith } from '../shared/fixtures';
import { toCopyText, toCsv } from './toCsv';

function planOf(item: AnalysisCase) {
  const { view, reviewed } = reviewedOf(item);
  return buildDisposalPlan(view, reviewed);
}
const linesOf = (item: AnalysisCase) => toCsv(planOf(item)).slice(1).split('\r\n');

describe('toCsv', () => {
  it('has one line for each object, and the ones to look up in the original at the end', () => {
    const snapshot = snapshotWith({ messageOrigins: ['巡查表第 2 行', null, null, null, null] });
    expect(linesOf(judgedCase({ analysisSnapshot: snapshot }))).toEqual([
      '"材料","出处","对象","类型","做什么","为什么","风险","打码后的原话"',
      '"材料 3","没填","wx_****teach31","账号","查收款方式","这个号和一笔钱连着，查它怎么收款，再看它还在哪里出现过","诈骗引流，高危","老师带着做首单，加 wx_****teach31 进群。"',
      '"材料 1","巡查表第 2 行","wx_****abc","账号","查账号","看这个号还在哪里出现过，再定要不要封","诈骗引流，中危","这边有个内部学习群，加 wx_****abc。"',
      '"材料 1","巡查表第 2 行","内部学习群","群组","查群","找到群号，看还有哪些号在往里拉人","诈骗引流，中危","这边有个内部学习群，加 wx_****abc。"',
      '"材料 3","没填","某个群","群组","看原文","原话只写了「进群」，没说是哪个群","诈骗引流，高危","老师带着做首单，加 wx_****teach31 进群。"',
    ]);
  });

  it('writes an account of several messages once, with one job and every message it is from', () => {
    const item = judgedCase({
      analysisSnapshot: snapshotWith({ messageOrigins: [null, null, '工单 1', null, null] }),
      // 材料 3 里这个号连着一笔钱，材料 4 里没有
      reviewDecisions: [onMessage(3, 'approved'), onMessage(4, 'approved')],
    });
    expect(linesOf(item)[1]).toBe(
      '"材料 3、4","材料 3：工单 1\n材料 4：没填","wx_****teach31","账号","查收款方式","这个号和一笔钱连着，查它怎么收款，再看它还在哪里出现过","材料 3：诈骗引流，高危\n材料 4：人工补上","材料 3：老师带着做首单，加 wx_****teach31 进群。\n材料 4：备用号 wx_****teach31，满了找我。"',
    );
    expect(toCopyText(planOf(item))).toBe('查收款方式：wx_****teach31（材料 3、4）');
    expect(planOf(item).map(({ targets }) => targets[0].action)).toEqual([
      '查收款方式',
      '查收款方式',
    ]);
  });

  it('starts with the mark that makes Excel read it as UTF-8', () => {
    expect(toCsv([]).charCodeAt(0)).toBe(0xfeff);
  });

  it.each(['=1+1', '+86', '-1', '@SUM(A1)', '\t=1', '\r=1', '\n=1'])(
    'keeps a cell that starts with a formula sign as text: %j',
    (text) => {
      const item = caseOf([], {
        analysisSnapshot: snapshotOf([{ text, risks: [{ riskLevel: 'high' }] }]),
        reviewDecisions: [onMessage(1, 'approved')],
      });
      expect(toCsv(planOf(item))).toContain(`,"'${text}"`);
    },
  );

  it('keeps quotes, commas and line breaks inside their cell', () => {
    const item = caseOf([], {
      analysisSnapshot: snapshotOf([{ text: '他说"加我",\n快点', risks: [{ riskLevel: 'high' }] }]),
      reviewDecisions: [onMessage(1, 'approved')],
    });
    expect(toCsv(planOf(item))).toContain(',"他说""加我"",\n快点"');
  });

  it('keeps a line for a confirmed message with nothing to look up, and for one added by hand', () => {
    const lines = linesOf(judgedCase({ reviewDecisions: [onMessage(2, 'approved')] }));
    expect(lines[1]).toBe(
      '"材料 2","没填","","","看原文","没有要查的账号、群或链接","人工补上","今天天气不错。"',
    );
  });

  it('leaves out what was removed by hand', () => {
    expect(linesOf(caseWithout('wx_****abc')).join()).not.toContain('"wx_****abc"');
  });

  it('says so when everything to look up in a message was removed by hand', () => {
    expect(linesOf(caseWithout('wx_****abc', '内部学习群'))[2]).toBe(
      '"材料 1","没填","","","看原文","要查的对象都人工去掉了","诈骗引流，中危","这边有个内部学习群，加 wx_****abc。"',
    );
  });
});

describe('toCopyText', () => {
  it('has one line for each object with what to do and where it comes from', () => {
    expect(toCopyText(planOf(judgedCase()))).toBe(
      '查收款方式：wx_****teach31（材料 3）\n查账号：wx_****abc（材料 1）\n查群：内部学习群（材料 1）',
    );
  });
});
