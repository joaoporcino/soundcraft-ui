import { map } from 'rxjs';

import { MixerConnection } from '../../mixer-connection';
import { MixerStore } from '../../state/mixer-store';
import { ChannelType } from '../../types';
import {
  deesserFrequencyToValue,
  ratioToValue,
  thresholdDBToValue,
  valueToDeesserFrequency,
  valueToRatio,
  valueToThresholdDB,
} from '../../utils/value-converters/processing-converters';
import { Processor, assertChannelType } from './processor';

/**
 * De-esser of an input channel
 */
export class Deesser extends Processor {
  /** `true` if the de-esser is switched on */
  readonly enabled$ = this.selectFlag('enabled');

  /** Linear frequency (between `0` and `1`) */
  readonly frequency$ = this.selectValue('freq');
  /** Frequency in Hz (between `2000` and `15000`) */
  readonly frequencyHz$ = this.frequency$.pipe(map(v => valueToDeesserFrequency(v)));

  /** Linear threshold (between `0` and `1`) */
  readonly threshold$ = this.selectValue('threshold');
  /** Threshold in dB (between `-90` and `6`) */
  readonly thresholdDB$ = this.threshold$.pipe(map(v => valueToThresholdDB(v)));

  /** Linear ratio value (between `0` and `1`, `1` is `1:1`, `0` is `Infinity:1`) */
  readonly ratio$ = this.selectValue('ratio');
  /** Ratio as `n` in `n:1` (between `1` and `Infinity`) */
  readonly ratioToOne$ = this.ratio$.pipe(map(v => valueToRatio(v)));

  constructor(
    conn: MixerConnection,
    store: MixerStore,
    channelType: ChannelType,
    channelId: string,
    linkedChannelIds: () => string[],
  ) {
    assertChannelType(channelType, ['i'], 'De-esser');
    super(conn, store, channelId, linkedChannelIds, 'deesser');
  }

  /** @param value `true` switches the de-esser on */
  setEnabled(value: boolean) {
    this.setFlag('enabled', value);
  }

  /** Switch the de-esser on */
  enable() {
    this.setEnabled(true);
  }

  /** Switch the de-esser off */
  disable() {
    this.setEnabled(false);
  }

  /** Switch the de-esser on or off */
  toggleEnabled() {
    this.changeValue(this.enabled$, v => this.setEnabled(!v));
  }

  /** @param value linear value between `0` and `1` */
  setFrequency(value: number) {
    this.setValue('freq', value);
  }

  /** @param hz between `2000` and `15000` */
  setFrequencyHz(hz: number) {
    this.setFrequency(deesserFrequencyToValue(hz));
  }

  /** @param offsetHz value (Hz) to add to the current frequency */
  changeFrequencyHz(offsetHz: number) {
    this.changeValue(this.frequencyHz$, v => this.setFrequencyHz(v + offsetHz));
  }

  /** @param value linear value between `0` and `1` */
  setThreshold(value: number) {
    this.setValue('threshold', value);
  }

  /** @param dbValue between `-90` and `6` */
  setThresholdDB(dbValue: number) {
    this.setThreshold(thresholdDBToValue(dbValue));
  }

  /** @param offsetDB value (dB) to add to the current threshold */
  changeThresholdDB(offsetDB: number) {
    this.changeValue(this.thresholdDB$, v => this.setThresholdDB(v + offsetDB));
  }

  /** @param value linear value between `0` and `1` (`1` is `1:1`) */
  setRatio(value: number) {
    this.setValue('ratio', value);
  }

  /** @param ratio `n` in `n:1`, at least `1` */
  setRatioToOne(ratio: number) {
    this.setRatio(ratioToValue(ratio));
  }

  /** @param offset value to add to `n` in `n:1` */
  changeRatioToOne(offset: number) {
    this.changeValue(this.ratioToOne$, v => this.setRatioToOne(v + offset));
  }
}
