export interface Step {
  readonly size: number;
  readonly unit: string;
}
export function locked(): boolean;
export function stepsFor(control: object): Step[] | null;
