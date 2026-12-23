import { Observable, take } from 'rxjs';

import { MixerConnection } from '../../mixer-connection';
import { MixerStore } from '../../state/mixer-store';
import { selectBoolean, selectRawValue } from '../../state/state-selectors';
import { ChannelType } from '../../types';
import { clamp } from '../../utils';

/** Throw if the processing is not available for the channel type */
export function assertChannelType(
  type: ChannelType,
  allowed: readonly ChannelType[],
  processing: string,
): void {
  if (!allowed.includes(type)) {
    throw new Error(`${processing} is not available for channel type "${type}"`);
  }
}

/**
 * Base class of a processing section of a channel, e.g. `i.2.gate`
 */
export abstract class Processor {
  /**
   * @param conn mixer connection
   * @param store mixer store
   * @param channelId channel ID in the state, e.g. `i.2`
   * @param linkedChannelIds IDs of this channel and its stereo-linked partner, read on every write
   * @param section name of the section in the state, e.g. `gate`
   */
  constructor(
    protected conn: MixerConnection,
    protected store: MixerStore,
    protected channelId: string,
    protected linkedChannelIds: () => string[],
    private section: string,
  ) {}

  /** State paths which are written for a parameter */
  protected writePaths(param: string): string[] {
    return this.linkedChannelIds().map(cid => `${cid}.${this.section}.${param}`);
  }

  protected selectValue(param: string): Observable<number> {
    return this.store.state$.pipe(
      selectRawValue<number>(`${this.channelId}.${this.section}.${param}`),
    );
  }

  protected selectFlag(param: string): Observable<boolean> {
    return this.store.state$.pipe(selectBoolean(`${this.channelId}.${this.section}.${param}`));
  }

  protected setValue(param: string, value: number) {
    const clamped = clamp(value, 0, 1);
    this.writePaths(param).forEach(path => this.conn.setd(path, clamped));
  }

  protected setFlag(param: string, value: boolean) {
    this.writePaths(param).forEach(path => this.conn.setdBool(path, value));
  }

  /** Read the current value once and write the new one */
  protected changeValue<T>(source$: Observable<T>, write: (current: T) => void) {
    source$.pipe(take(1)).subscribe(write);
  }
}
