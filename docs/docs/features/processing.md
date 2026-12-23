---
sidebar_position: 6
---

# Gate, compressor, de-esser and other processing

The processing of a channel is available on the channels of the master bus (`MasterChannel`)
and on the master bus itself:

| Property     | Channels                                   | Object                                    |
| ------------ | ------------------------------------------ | ----------------------------------------- |
| `gate`       | input, line, player, FX, sub group and AUX | `Gate`                                    |
| `compressor` | input, line, player, FX, sub group and AUX | `Compressor` (master: `MasterCompressor`) |
| `deesser`    | input                                      | `Deesser`                                 |
| `digitech`   | input 1 and 2                              | `Digitech`                                |
| `graphicEq`  | AUX and master                             | `GraphicEq` (master: `MasterGraphicEq`)   |
| `invert$`    | input, line and AUX (master: `invertL$`)   | phase invert                              |

Accessing a property on another channel type throws an error.
Every parameter has a linear setter (between `0` and `1`) and an observable.
When channels are stereo-linked, gate, compressor, de-esser, DigiTech and graphic EQ are written to both channels.
Phase invert is only written to the channel itself.

```ts
const input = conn.master.input(3);
input.gate.setThresholdDB(-40);
input.compressor.setRatioToOne(4);
input.compressor.changeThresholdDB(-3);
input.deesser.enable();
conn.master.aux(1).graphicEq.band(18).setGainDB(-6);
conn.master.compressor.left.setOutputGainDB(3);
```

:::caution[Unit conversions]

The unit conversions are the ones of the mixer's web app
([official Ui24R demo](https://www.soundcraft.com/ui24-software-demo/mixer.html)).
They have not been verified against the audio behavior of a physical mixer.
The library does not set the `prmod` marker ("preset modified") which the web app sets on edits.

:::

## Gate

The on/off switch of the gate is `bypass` (the same one the web app uses).
On the Ui12 and Ui16 the web app only offers the threshold.

| Parameter | Linear (`0..1`)                 | Unit                                                             |
| --------- | ------------------------------- | ---------------------------------------------------------------- |
| Bypass    | `bypass$`, `setBypass(value)`   | `bypass()`, `unbypass()`, `toggleBypass()`                       |
| Threshold | `threshold$`, `setThreshold(v)` | `thresholdDB$`, `setThresholdDB`, `changeThresholdDB` (-∞..6 dB) |
| Attack    | `attack$`, `setAttack(v)`       | `attackMs$`, `setAttackMs`, `changeAttackMs` (1..400 ms)         |
| Hold      | `hold$`, `setHold(v)`           | `holdMs$`, `setHoldMs`, `changeHoldMs` (1..2000 ms)              |
| Release   | `release$`, `setRelease(v)`     | `releaseMs$`, `setReleaseMs`, `changeReleaseMs` (5..2000 ms)     |
| Depth     | `depth$`, `setDepth(v)`         | `depthDB$`, `setDepthDB`, `changeDepthDB` (-∞..0 dB)             |

## Compressor

| Parameter   | Linear (`0..1`)                   | Unit                                                                      |
| ----------- | --------------------------------- | ------------------------------------------------------------------------- |
| Bypass      | `bypass$`, `setBypass(value)`     | `bypass()`, `unbypass()`, `toggleBypass()`                                |
| Threshold   | `threshold$`, `setThreshold(v)`   | `thresholdDB$`, `setThresholdDB`, `changeThresholdDB` (-90..6 dB)         |
| Ratio       | `ratio$`, `setRatio(v)`           | `ratioToOne$`, `setRatioToOne`, `changeRatioToOne` (1..`Infinity`, `n:1`) |
| Attack      | `attack$`, `setAttack(v)`         | `attackMs$`, `setAttackMs`, `changeAttackMs` (1..400 ms)                  |
| Release     | `release$`, `setRelease(v)`       | `releaseMs$`, `setReleaseMs`, `changeReleaseMs` (10..2000 ms)             |
| Output gain | `outputGain$`, `setOutputGain(v)` | `outputGainDB$`, `setOutputGainDB`, `changeOutputGainDB` (-24..48 dB)     |
| Soft knee   | `softKnee$`, `setSoftKnee(value)` | `toggleSoftKnee()`                                                        |
| Auto gain   | `autoGain$`, `setAutoGain(value)` | player channels only, Ui24R only                                          |

The master compressor (`conn.master.compressor`) has `bypass$`, `linked$`, `setLinked(value)` and the sides `left` and `right`
with the parameters above. While the sides are linked, every write goes to both.
`setLinked()` does not copy the settings of one side to the other.

## De-esser

| Parameter | Linear (`0..1`)                 | Unit                                                                   |
| --------- | ------------------------------- | ---------------------------------------------------------------------- |
| On/off    | `enabled$`, `setEnabled(value)` | `enable()`, `disable()`, `toggleEnabled()`                             |
| Frequency | `frequency$`, `setFrequency(v)` | `frequencyHz$`, `setFrequencyHz`, `changeFrequencyHz` (2000..15000 Hz) |
| Threshold | `threshold$`, `setThreshold(v)` | `thresholdDB$`, `setThresholdDB`, `changeThresholdDB` (-90..6 dB)      |
| Ratio     | `ratio$`, `setRatio(v)`         | `ratioToOne$`, `setRatioToOne`, `changeRatioToOne`                     |

## DigiTech

`enabled$`, `setEnabled`, `enable`, `disable`, `toggleEnabled`,
`amp$`/`setAmp(id)` and `cab$`/`setCab(id)` (integer model IDs of the mixer),
`gain$`/`setGain(v)`, `level$`/`setLevel(v)`,
`bass$`, `mid$`, `treble$`, `bassPercent$`, `midPercent$`, `treblePercent$`,
`setTone(tone, v)` and `setTonePercent(tone, percent)` (-100..100).

## Graphic EQ

`conn.master.aux(n).graphicEq` has `bypass$`, `setBypass`, `bypass`, `unbypass`, `toggleBypass`,
`band(1..31)` with `gain$`, `setGain(v)`, `gainDB$`, `setGainDB`, `changeGainDB` (±15 dB),
and `highPass$`/`setHighPass(v)`, `lowPass$`/`setLowPass(v)`.
`conn.master.graphicEq` has the bypass, `linked$`, `setLinked` and the curves `left` and `right`.

The high-pass and low-pass filters of the outputs (Ui24R only) only have linear setters:
their frequency scale is not confirmed.

## Not covered

- `gate.enabled`, `dyn.gain` and `m.dyn.*.hold`: the web app has no control for them, their meaning is not confirmed
- the gate of the master bus: the web app does not offer it
- the feedback suppressor (`afs.*`)
