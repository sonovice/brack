# Browser Modular Synth

This context describes a browser-based modular synthesizer in which one musician builds and plays a sound-processing graph by connecting modules with cables.

## Language

**Rack**:
The workspace in which a musician places and connects modules.
_Avoid_: Canvas, board, project

**Module**:
A sound-generating, sound-processing, control, or input/output unit placed in the Rack.
_Avoid_: Node, block, device

**Module Port**:
A visible signal input or output connection on a Module. A Module may expose multiple input Module Ports; each accepts at most one Cable, while an output Module Port may feed multiple Cables.
_Avoid_: MIDI port, socket, connector, endpoint

**Cable**:
A connection from one output Module Port to one input Module Port.
_Avoid_: Edge, wire, link

**Signal**:
A continuously represented, potentially polyphonic value carried through a Cable. Audio, pitch, velocity, gates, and triggers are all Signals rather than different connection types.
_Avoid_: Event, message, MIDI signal

**Virtual Voltage**:
The shared numeric convention through which Modules interpret Signals: audio and bipolar modulation are nominally -5 V to +5 V, while unipolar modulation is 0 V to 10 V.
_Avoid_: Normalized value, raw float

**Voice Channel**:
One of up to 16 ordered values carried simultaneously by a Signal through a single Cable.
_Avoid_: Track, lane, separate cable

**Patch**:
The complete playable arrangement of Modules, their settings, and their Cables.
_Avoid_: Project, preset, graph

**MIDI Input Module**:
A Module that listens to one MIDI Device Port on one selected MIDI Channel or in Omni mode and translates up to 16 held notes into pitch, velocity, Gate, and Trigger Signals. Raw MIDI events do not travel through the Patch.
_Avoid_: MIDI node, MIDI cable

**MIDI Device Port**:
An external MIDI input exposed through Web MIDI, carrying the standard 16 MIDI Channels before notes enter a MIDI Input Module.
_Avoid_: Module Port, MIDI cable

**MIDI Channel**:
One of the 16 standard addressing lanes within a MIDI Device Port. MIDI Channels exist outside the Patch and are distinct from a Cable's Voice Channels.
_Avoid_: Voice Channel, track

**Pitch Signal**:
A Signal representing the pitch of a played note at one virtual volt per octave, with C4 at 0 V.
_Avoid_: MIDI note, frequency value

**Velocity Signal**:
A unipolar 0 V to 10 V Signal representing the strike intensity of a played note.
_Avoid_: Volume, MIDI velocity event

**Gate**:
A Signal that remains at 10 V while its corresponding note is held and otherwise remains at 0 V.
_Avoid_: Trigger, note-on event

**Trigger**:
A short 10 V Signal pulse emitted for every note-on, including a new note played while another note remains held.
_Avoid_: Gate, click, note-on event

**Arpeggiator**:
A Module that turns polyphonic pitch, velocity, and Gate Signals for a set of held notes into a monophonic, clocked sequence of pitch, velocity, Gate, and Trigger Signals. It has an internal clock that can be overridden by an external Clock Signal.
_Avoid_: Sequencer, MIDI arpeggiator

**Waveshaper**:
A Module that changes a Signal through a nonlinear transfer curve to create harmonic distortion.
_Avoid_: Shaper, distortion effect

**Feedback Delay**:
A Module that delays a Signal by exactly one sample so a musician can create an explicit feedback path without an instantaneous graph cycle.
_Avoid_: Echo, audio delay, hidden delay

**Granular Synthesizer**:
A post-MVP Module that creates sound by selecting, overlapping, and transforming short grains from a loaded sample.
_Avoid_: Granular effect, sampler

**Clock Signal**:
A repeating pulse Signal used to synchronize Modules that advance over time.
_Avoid_: Tempo, timer, Trigger

**Core Module**:
One of the Modules required for the first playable release: oscillator, noise generator, filter, envelope, LFO, VCA, mixer, equalizer, Waveshaper, arpeggiator, MIDI input, utility, or audio output.
_Avoid_: Basic node, standard component
