import { describe, expect, it } from 'vitest';
import { escapeLikeKeyword } from './catalog-query';

describe('escapeLikeKeyword', () => {
  it('escapes LIKE wildcards and escape characters', () => {
    expect(escapeLikeKeyword('100%纯_果汁\\限定')).toBe('100\\%纯\\_果汁\\\\限定');
  });

  it('leaves ordinary characters unchanged', () => {
    expect(escapeLikeKeyword('农夫山泉 550ml')).toBe('农夫山泉 550ml');
  });
});
