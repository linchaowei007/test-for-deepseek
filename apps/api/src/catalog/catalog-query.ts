export function escapeLikeKeyword(keyword: string): string {
  return keyword.replace(/[\\%_]/g, '\\$&');
}
