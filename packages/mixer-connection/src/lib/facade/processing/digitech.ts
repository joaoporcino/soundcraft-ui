import { map } from 'rxjs';

import { MixerConnection } from '../../mixer-connection';
import { MixerStore } from '../../state/mixer-store';
import { ChannelType } from '../../types';
import { clamp } from '../../utils';
import { linearMappingValueToRange } from '../../utils/value-converters/value-converters';
import { Processor, assertChannelType } from './processor';

/** Tone controls of the DigiTech amp simulation */
export type DigitechTone = 'bass' | 'mid' | 'treble';

/**
 * DigiTech amp simulation. Only available for input channels 1 and 2.
 */
export class Digitech extends Processor {
  /** `true` if the amp simulation is switched on */
  readonly enabled$ = this.selectFlag('enabled');

  /** ID of the amp model, as used by the mixer (`0` is direct) */
  readonly amp$ = this.selectValue('amp');
  /** ID of the cabinet model, as used by the mixer */
  readonly cab$ = this.selectValue('cab');

  /** Linear gain (between `0` and `1`, shown as percentage by the web app) */
  readonly gain$ = this.selectValue('gain');
  /** Linear output level (between `0` and `1`, shown as percentage by the web app) */
  readonly level$ = this.selectValue('level');

  /** Linear bass, mid and treble (between `0` and `1`, `0.5` is neutral) */
  readonly bass$ = this.selectValue('bass');
  readonly mid$ = this.selectValue('mid');
  readonly treble$ = this.selectValue('treble');

  /** Bass, mid and treble in percent (between `-100` and `100`) */
  readonly bassPercent$ = this.bass$.pipe(map(v => linearMappingValueToRange(v, -100, 100)));
  readonly midPercent$ = this.mid$.pipe(map(v => linearMappingValueToRange(v, -100, 100)));
  readonly treblePercent$ = this.treble$.pipe(map(v => linearMappingValueToRange(v, -100, 100)));

  constructor(
    conn: MixerConnection,
    store: MixerStore,
    channelType: ChannelType,
    channel: number,
    channelId: string,
    linkedChannelIds: () => string[],
  ) {
    assertChannelType(channelType, ['i'], 'DigiTech');
    if (channel > 2) {
      throw new Error('DigiTech is only available for input channels 1 and 2');
    }
    super(conn, store, channelId, linkedChannelIds, 'digitech');
  }

  /** @param value `true` switches the amp simulation on */
  setEnabled(value: boolean) {
    this.setFlag('enabled', value);
  }

  /** Switch the amp simulation on */
  enable() {
    this.setEnabled(true);
  }

  /** Switch the amp simulation off */
  disable() {
    this.setEnabled(false);
  }

  /** Switch the amp simulation on or off */
  toggleEnabled() {
    this.changeValue(this.enabled$, v => this.setEnabled(!v));
  }

  /** @param id amp model ID as used by the mixer */
  setAmp(id: number) {
    this.setModel('amp', id);
  }

  /** @param id cabinet model ID as used by the mixer */
  setCab(id: number) {
    this.setModel('cab', id);
  }

  /** @param value linear value between `0` and `1` */
  setGain(value: number) {
    this.setValue('gain', value);
  }

  /** @param value linear value between `0` and `1` */
  setLevel(value: number) {
    this.setValue('level', value);
  }

  /**
   * @param tone `bass`, `mid` or `treble`
   * @param value linear value between `0` and `1` (`0.5` is neutral)
   */
  setTone(tone: DigitechTone, value: number) {
    this.setValue(tone, value);
  }

  /**
   * @param tone `bass`, `mid` or `treble`
   * @param percent between `-100` and `100`
   */
  setTonePercent(tone: DigitechTone, percent: number) {
    this.setTone(tone, (clamp(percent, -100, 100) + 100) / 200);
  }

  /** Model IDs are integers, not linear values */
  private setModel(param: 'amp' | 'cab', id: number) {
    if (!Number.isInteger(id) || id < 0) {
      throw new Error('DigiTech model ID must be a non-negative integer');
    }
    this.writePaths(param).forEach(path => this.conn.setd(path, id));
  }
}
