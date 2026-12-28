export interface SourcesRule {
  readonly all: boolean;
  readonly heading: string;
}
export function citedOn(
  elements: readonly object[],
): readonly (readonly [id: string, entry: string, where: string])[];
export function sourcesKey(elements: readonly object[]): string;
export function withSources(
  before: readonly object[],
  after: readonly object[],
  rule: SourcesRule | undefined,
): readonly object[];
