//! Real-time DSP core for Browser Rack.
//!
//! The public graph API deliberately uses the same vocabulary as the Patch format. Graph
//! mutations are queued and become visible together at the next render-quantum boundary.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::f32::consts::TAU;
use wasm_bindgen::prelude::*;

pub const MAX_VOICES: usize = 16;
const VOICE_PORTS: [&str; MAX_VOICES] = [
    "voice-1", "voice-2", "voice-3", "voice-4", "voice-5", "voice-6", "voice-7", "voice-8",
    "voice-9", "voice-10", "voice-11", "voice-12", "voice-13", "voice-14", "voice-15", "voice-16",
];
const MIX_INPUTS: [&str; 4] = ["in-1", "in-2", "in-3", "in-4"];
const MIX_LEVELS: [&str; 4] = ["level-1", "level-2", "level-3", "level-4"];
const MIX_PANS: [&str; 4] = ["pan-1", "pan-2", "pan-3", "pan-4"];
const MIX_MUTES: [&str; 4] = ["mute-1", "mute-2", "mute-3", "mute-4"];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Signal {
    values: [f32; MAX_VOICES],
    channels: usize,
}

impl Default for Signal {
    fn default() -> Self {
        Self {
            values: [0.0; MAX_VOICES],
            channels: 1,
        }
    }
}

impl Signal {
    pub fn from_values(values: &[f32]) -> Self {
        let mut signal = Self {
            channels: values.len().clamp(1, MAX_VOICES),
            ..Default::default()
        };
        for (target, value) in signal.values.iter_mut().zip(values.iter()) {
            *target = finite(*value);
        }
        signal
    }

    pub fn channels(&self) -> usize {
        self.channels
    }
    pub fn values(&self) -> &[f32] {
        &self.values[..self.channels]
    }

    pub fn value_for_voice(&self, voice: usize, requested_channels: usize) -> f32 {
        if self.channels == 1 && requested_channels > 1 {
            self.values[0]
        } else if voice < self.channels {
            self.values[voice]
        } else {
            0.0
        }
    }

    fn set(&mut self, voice: usize, value: f32) {
        if voice < MAX_VOICES {
            self.channels = self.channels.max(voice + 1);
            self.values[voice] = finite(value);
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum MidiMessage {
    NoteOn { note: u8, velocity: u8 },
    NoteOff { note: u8 },
    PitchBend(f32),
    ModWheel(u8),
    ChannelPressure(u8),
    Sustain(bool),
    Clock,
    Start,
    Stop,
}

#[derive(Clone, Copy, Debug)]
struct Voice {
    note: u8,
    velocity: u8,
    age: u64,
    active: bool,
    held: bool,
    trigger: bool,
}

impl Default for Voice {
    fn default() -> Self {
        Self {
            note: 60,
            velocity: 0,
            age: 0,
            active: false,
            held: false,
            trigger: false,
        }
    }
}

#[derive(Debug)]
pub struct MidiVoiceAllocator {
    voices: [Voice; MAX_VOICES],
    age: u64,
    sustain: bool,
    pitch_bend: f32,
    mod_wheel: u8,
    pressure: u8,
    clock: bool,
    start: bool,
    stop: bool,
}

impl Default for MidiVoiceAllocator {
    fn default() -> Self {
        Self {
            voices: [Voice::default(); MAX_VOICES],
            age: 0,
            sustain: false,
            pitch_bend: 0.0,
            mod_wheel: 0,
            pressure: 0,
            clock: false,
            start: false,
            stop: false,
        }
    }
}

impl MidiVoiceAllocator {
    pub fn handle(&mut self, message: MidiMessage) {
        match message {
            MidiMessage::NoteOn { note, velocity: 0 } => self.note_off(note),
            MidiMessage::NoteOn { note, velocity } => {
                self.age = self.age.wrapping_add(1);
                let slot = self
                    .voices
                    .iter()
                    .position(|voice| !voice.active)
                    .unwrap_or_else(|| {
                        self.voices
                            .iter()
                            .enumerate()
                            .min_by_key(|(_, voice)| voice.age)
                            .unwrap()
                            .0
                    });
                self.voices[slot] = Voice {
                    note,
                    velocity,
                    age: self.age,
                    active: true,
                    held: true,
                    trigger: true,
                };
            }
            MidiMessage::NoteOff { note } => self.note_off(note),
            MidiMessage::Sustain(active) => {
                self.sustain = active;
                if !active {
                    for voice in &mut self.voices {
                        if voice.active && !voice.held {
                            voice.active = false;
                        }
                    }
                }
            }
            MidiMessage::PitchBend(value) => self.pitch_bend = value.clamp(-1.0, 1.0),
            MidiMessage::ModWheel(value) => self.mod_wheel = value,
            MidiMessage::ChannelPressure(value) => self.pressure = value,
            MidiMessage::Clock => self.clock = true,
            MidiMessage::Start => self.start = true,
            MidiMessage::Stop => self.stop = true,
        }
    }

    fn note_off(&mut self, note: u8) {
        if let Some(voice) = self
            .voices
            .iter_mut()
            .find(|voice| voice.active && voice.note == note)
        {
            voice.held = false;
            if !self.sustain {
                voice.active = false;
            }
        }
    }

    pub fn advance_sample(&mut self) {
        for voice in &mut self.voices {
            voice.trigger = false;
        }
        self.clock = false;
        self.start = false;
        self.stop = false;
    }

    pub fn pitch(&self) -> Signal {
        self.latched_voice_signal(|v| (v.note as f32 - 60.0) / 12.0 + self.pitch_bend / 6.0)
    }
    pub fn velocity(&self) -> Signal {
        self.latched_voice_signal(|v| v.velocity as f32 / 127.0 * 10.0)
    }
    pub fn gate(&self) -> Signal {
        self.voice_signal(|v| if v.active { 10.0 } else { 0.0 })
    }
    pub fn trigger(&self) -> Signal {
        self.voice_signal(|v| if v.trigger { 10.0 } else { 0.0 })
    }
    pub fn pitch_bend(&self) -> Signal {
        Signal::from_values(&[self.pitch_bend * 5.0])
    }
    pub fn mod_wheel(&self) -> Signal {
        Signal::from_values(&[self.mod_wheel as f32 / 127.0 * 10.0])
    }
    pub fn pressure(&self) -> Signal {
        Signal::from_values(&[self.pressure as f32 / 127.0 * 10.0])
    }
    pub fn clock(&self) -> Signal {
        Signal::from_values(&[if self.clock { 10.0 } else { 0.0 }])
    }
    pub fn start(&self) -> Signal {
        Signal::from_values(&[if self.start { 10.0 } else { 0.0 }])
    }
    pub fn stop(&self) -> Signal {
        Signal::from_values(&[if self.stop { 10.0 } else { 0.0 }])
    }
    pub fn active_notes(&self) -> Vec<u8> {
        self.voices
            .iter()
            .filter(|v| v.active)
            .map(|v| v.note)
            .collect()
    }

    fn voice_signal(&self, value: impl Fn(&Voice) -> f32) -> Signal {
        let mut signal = Signal {
            channels: MAX_VOICES,
            ..Default::default()
        };
        for (index, voice) in self.voices.iter().enumerate() {
            signal.values[index] = if voice.active || voice.trigger {
                finite(value(voice))
            } else {
                0.0
            };
        }
        signal
    }

    fn latched_voice_signal(&self, value: impl Fn(&Voice) -> f32) -> Signal {
        let mut signal = Signal {
            channels: MAX_VOICES,
            ..Default::default()
        };
        for (index, voice) in self.voices.iter().enumerate() {
            signal.values[index] = finite(value(voice));
        }
        signal
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ModuleKind {
    MidiInput,
    ScreenKeyboard,
    Vco,
    Noise,
    Adsr,
    Lfo,
    Arpeggiator,
    Vca,
    MultimodeFilter,
    Mixer,
    ParametricEq,
    Waveshaper,
    Attenuverter,
    VoiceSplit,
    VoiceMerge,
    FeedbackDelay,
    Scope,
    AudioOutput,
    Missing,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ModuleSpec {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: ModuleKind,
    #[serde(default = "module_version")]
    pub version: u32,
    #[serde(default)]
    pub parameters: HashMap<String, f32>,
}

fn module_version() -> u32 {
    1
}

impl ModuleSpec {
    pub fn new(id: impl Into<String>, kind: ModuleKind) -> Self {
        Self {
            id: id.into(),
            parameters: defaults(&kind),
            kind,
            version: 1,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Cable {
    #[serde(rename = "sourceModule")]
    pub source_module: String,
    #[serde(rename = "sourcePort")]
    pub source_port: String,
    #[serde(rename = "targetModule")]
    pub target_module: String,
    #[serde(rename = "targetPort")]
    pub target_port: String,
}

impl Cable {
    pub fn new(
        source_module: impl Into<String>,
        source_port: impl Into<String>,
        target_module: impl Into<String>,
        target_port: impl Into<String>,
    ) -> Self {
        Self {
            source_module: source_module.into(),
            source_port: source_port.into(),
            target_module: target_module.into(),
            target_port: target_port.into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum GraphError {
    DuplicateModule(String),
    UnknownModule(String),
    UnknownPort { module: String, port: String },
    InputOccupied { module: String, port: String },
    InstantaneousCycle,
    InvalidPatch(String),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct PatchGraph {
    modules: Vec<ModuleSpec>,
    cables: Vec<Cable>,
}

#[derive(Clone, Debug)]
enum Command {
    Parameter {
        module: String,
        parameter: String,
        value: f32,
    },
}

#[derive(Clone, Debug, Default)]
struct ModuleState {
    phase: [f32; MAX_VOICES],
    secondary: [f32; MAX_VOICES],
    envelope: [f32; MAX_VOICES],
    gate: [bool; MAX_VOICES],
    stage: [u8; MAX_VOICES],
    delay: Signal,
    noise: u64,
    noise_seed: u64,
    noise_streams: [u64; MAX_VOICES],
    scope_slot: usize,
    biquad_x1: [f32; MAX_VOICES],
    biquad_x2: [f32; MAX_VOICES],
    biquad_y1: [f32; MAX_VOICES],
    biquad_y2: [f32; MAX_VOICES],
}

#[derive(Clone, Debug)]
struct RuntimeModule {
    spec: ModuleSpec,
    targets: HashMap<String, f32>,
    state: ModuleState,
    outputs: HashMap<String, Signal>,
}

#[derive(Clone, Debug)]
pub struct RenderedQuantum {
    pub left: Vec<f32>,
    pub right: Vec<f32>,
    pub peak: f32,
}

pub struct Engine {
    sample_rate: f32,
    modules: Vec<RuntimeModule>,
    index: HashMap<String, usize>,
    cables: Vec<Cable>,
    order: Vec<usize>,
    commands: VecDeque<Command>,
    midi: HashMap<String, MidiVoiceAllocator>,
    muted: bool,
    peak: f32,
    cpu_load: f32,
    dc_input: [f32; 2],
    dc_output: [f32; 2],
    scope_a: Vec<f32>,
    scope_b: Vec<f32>,
    scope_cursor: usize,
}

impl Engine {
    pub fn new(sample_rate: f32) -> Self {
        Self {
            sample_rate: sample_rate.max(8_000.0),
            modules: vec![],
            index: HashMap::new(),
            cables: vec![],
            order: vec![],
            commands: VecDeque::new(),
            midi: HashMap::new(),
            muted: false,
            peak: 0.0,
            cpu_load: 0.0,
            dc_input: [0.0; 2],
            dc_output: [0.0; 2],
            scope_a: vec![0.0; 128],
            scope_b: vec![0.0; 128],
            scope_cursor: 0,
        }
    }

    pub fn add_module(&mut self, spec: ModuleSpec) -> Result<(), GraphError> {
        if self.index.contains_key(&spec.id) {
            return Err(GraphError::DuplicateModule(spec.id));
        }
        let index = self.modules.len();
        let scope_slot = self
            .modules
            .iter()
            .filter(|module| module.spec.kind == ModuleKind::Scope)
            .count();
        if spec.kind == ModuleKind::Scope && self.scope_a.len() < (scope_slot + 1) * 128 {
            self.scope_a.resize((scope_slot + 1) * 128, 0.0);
            self.scope_b.resize((scope_slot + 1) * 128, 0.0);
        }
        if matches!(
            spec.kind,
            ModuleKind::MidiInput | ModuleKind::ScreenKeyboard
        ) {
            self.midi
                .insert(spec.id.clone(), MidiVoiceAllocator::default());
        }
        self.index.insert(spec.id.clone(), index);
        self.modules.push(RuntimeModule {
            outputs: initial_outputs(&spec.kind),
            targets: spec.parameters.clone(),
            spec,
            state: ModuleState {
                noise: (index as u64 + 1).wrapping_mul(0x9e3779b97f4a7c15),
                noise_seed: u64::MAX,
                scope_slot,
                ..Default::default()
            },
        });
        self.compile()
    }

    pub fn connect(&mut self, cable: Cable) -> Result<(), GraphError> {
        self.validate_cable(&cable)?;
        if self.cables.iter().any(|existing| {
            existing.target_module == cable.target_module
                && existing.target_port == cable.target_port
        }) {
            return Err(GraphError::InputOccupied {
                module: cable.target_module,
                port: cable.target_port,
            });
        }
        self.cables.push(cable);
        if let Err(error) = self.compile() {
            self.cables.pop();
            return Err(error);
        }
        Ok(())
    }

    pub fn disconnect(&mut self, target_module: &str, target_port: &str) {
        self.cables.retain(|cable| {
            cable.target_module != target_module || cable.target_port != target_port
        });
        let _ = self.compile();
    }

    pub fn queue_parameter(
        &mut self,
        module: &str,
        parameter: &str,
        value: f32,
    ) -> Result<(), GraphError> {
        if !self.index.contains_key(module) {
            return Err(GraphError::UnknownModule(module.into()));
        }
        self.commands.push_back(Command::Parameter {
            module: module.into(),
            parameter: parameter.into(),
            value: finite(value),
        });
        Ok(())
    }

    pub fn parameter(&self, module: &str, parameter: &str) -> Option<f32> {
        self.index
            .get(module)
            .and_then(|index| self.modules[*index].targets.get(parameter).copied())
    }

    pub fn midi(&mut self, module: &str, message: MidiMessage) -> Result<(), GraphError> {
        self.midi
            .get_mut(module)
            .ok_or_else(|| GraphError::UnknownModule(module.into()))?
            .handle(message);
        Ok(())
    }

    pub fn set_muted(&mut self, muted: bool) {
        self.muted = muted;
    }
    pub fn peak(&self) -> f32 {
        self.peak
    }
    pub fn cpu_load(&self) -> f32 {
        self.cpu_load
    }

    pub fn render_quantum(&mut self, frames: usize) -> RenderedQuantum {
        let mut left = vec![0.0; frames];
        let mut right = vec![0.0; frames];
        self.render_into(&mut left, &mut right);
        RenderedQuantum {
            left,
            right,
            peak: self.peak,
        }
    }

    pub fn render_into(&mut self, left: &mut [f32], right: &mut [f32]) {
        let began = instant_now();
        self.apply_commands();
        self.peak = 0.0;
        for frame in 0..left.len().min(right.len()) {
            self.scope_cursor = frame.min(127);
            let mut output_left = 0.0;
            let mut output_right = 0.0;
            for position in 0..self.order.len() {
                let index = self.order[position];
                self.render_module(index);
                if self.modules[index].spec.kind == ModuleKind::AudioOutput {
                    let l = self.input(index, "left");
                    let r = self.input(index, "right");
                    let gain = param(&self.modules[index].spec, "gain").clamp(0.0, 2.0);
                    let module_muted = param(&self.modules[index].spec, "mute") >= 0.5;
                    if module_muted {
                        continue;
                    }
                    output_left += sum_signal(l) / 5.0 * gain;
                    output_right += if self.has_input(index, "right") {
                        sum_signal(r) / 5.0 * gain
                    } else {
                        sum_signal(l) / 5.0 * gain
                    };
                }
            }
            if self.muted {
                output_left = 0.0;
                output_right = 0.0;
            }
            let filtered_left = finite(output_left) - self.dc_input[0] + 0.995 * self.dc_output[0];
            let filtered_right =
                finite(output_right) - self.dc_input[1] + 0.995 * self.dc_output[1];
            self.dc_input = [finite(output_left), finite(output_right)];
            self.dc_output = [finite(filtered_left), finite(filtered_right)];
            left[frame] = limiter(filtered_left);
            right[frame] = limiter(filtered_right);
            self.peak = self.peak.max(left[frame].abs()).max(right[frame].abs());
            for allocator in self.midi.values_mut() {
                allocator.advance_sample();
            }
        }
        let elapsed = instant_now() - began;
        let budget = left.len() as f64 / self.sample_rate as f64 * 1000.0;
        if budget > 0.0 && elapsed >= 0.0 {
            self.cpu_load = (elapsed / budget * 100.0) as f32;
        }
    }

    fn render_module(&mut self, index: usize) {
        self.smooth_parameters(index);
        let kind = self.modules[index].spec.kind.clone();
        match kind {
            ModuleKind::MidiInput | ModuleKind::ScreenKeyboard => {
                if let Some(midi) = self.midi.get(&self.modules[index].spec.id) {
                    let values = [
                        ("pitch", midi.pitch()),
                        ("velocity", midi.velocity()),
                        ("gate", midi.gate()),
                        ("trigger", midi.trigger()),
                        ("pitch-bend", midi.pitch_bend()),
                        ("mod-wheel", midi.mod_wheel()),
                        ("pressure", midi.pressure()),
                        ("clock", midi.clock()),
                        ("start", midi.start()),
                        ("stop", midi.stop()),
                    ];
                    for (port, signal) in values {
                        self.set_output(index, port, signal);
                    }
                }
            }
            ModuleKind::Vco => self.render_vco(index),
            ModuleKind::Noise => self.render_noise(index),
            ModuleKind::Adsr => self.render_adsr(index),
            ModuleKind::Lfo => self.render_lfo(index),
            ModuleKind::Vca => self.render_vca(index),
            ModuleKind::MultimodeFilter => self.render_filter(index),
            ModuleKind::Mixer => self.render_mixer(index),
            ModuleKind::ParametricEq => self.render_eq(index),
            ModuleKind::Waveshaper => self.render_waveshaper(index),
            ModuleKind::Attenuverter => self.render_attenuverter(index),
            ModuleKind::FeedbackDelay => {
                let previous = self.modules[index].state.delay;
                let next = self.input(index, "in");
                self.set_output(index, "out", previous);
                self.modules[index].state.delay = next;
            }
            ModuleKind::VoiceSplit => {
                let input = self.input(index, "in");
                for (voice, port) in VOICE_PORTS.iter().enumerate() {
                    self.set_output(
                        index,
                        port,
                        Signal::from_values(&[input.value_for_voice(voice, input.channels())]),
                    );
                }
            }
            ModuleKind::VoiceMerge => {
                let mut output = Signal::default();
                for (voice, port) in VOICE_PORTS.iter().enumerate() {
                    output.set(voice, self.input(index, port).value_for_voice(0, 1));
                }
                self.set_output(index, "out", output);
            }
            ModuleKind::Arpeggiator => self.render_arpeggiator(index),
            ModuleKind::Scope => {
                let a = self.input(index, "a").value_for_voice(0, 1);
                let b = self.input(index, "b").value_for_voice(0, 1);
                let has_trigger = self.has_input(index, "trigger");
                let trigger = if has_trigger {
                    self.input(index, "trigger").value_for_voice(0, 1)
                } else {
                    a
                };
                let active = if has_trigger {
                    trigger >= 5.0
                } else {
                    trigger >= 0.0
                };
                let previous = self.modules[index].state.gate[0];
                let mode = param(&self.modules[index].spec, "mode").round() as u8;
                let edge = (mode == 1 && active && !previous) || (mode == 2 && !active && previous);
                if edge {
                    self.modules[index].state.stage[0] = 128;
                }
                let slot = self.modules[index].state.scope_slot;
                let write_position = if mode == 0 {
                    Some(self.scope_cursor)
                } else {
                    let remaining = self.modules[index].state.stage[0];
                    (remaining > 0).then_some(128 - remaining as usize)
                };
                if let Some(position) = write_position {
                    self.scope_a[slot * 128 + position] = a;
                    self.scope_b[slot * 128 + position] = b;
                    if mode != 0 {
                        self.modules[index].state.stage[0] -= 1;
                    }
                }
                self.modules[index].state.gate[0] = active;
            }
            ModuleKind::AudioOutput | ModuleKind::Missing => {}
        }
    }

    fn render_vco(&mut self, index: usize) {
        let pitch = self.input(index, "pitch");
        let fm = self.input(index, "fm");
        let pulse_cv = self.input(index, "pulse-width");
        let sync = self.input(index, "sync");
        let voices = pitch
            .channels()
            .max(fm.channels())
            .max(pulse_cv.channels())
            .max(sync.channels());
        let frequency = param(&self.modules[index].spec, "frequency");
        let shape = param(&self.modules[index].spec, "shape") as i32;
        let fm_amount = param(&self.modules[index].spec, "fm-amount").clamp(-1.0, 1.0);
        let pulse_width = param(&self.modules[index].spec, "pulse-width");
        let pulse_amount = param(&self.modules[index].spec, "pulse-width-amount").clamp(-0.2, 0.2);
        let mut output = Signal::default();
        for voice in 0..voices {
            let hz = (frequency
                * 2.0_f32.powf(
                    pitch.value_for_voice(voice, voices)
                        + fm.value_for_voice(voice, voices) * fm_amount,
                ))
            .clamp(0.01, self.sample_rate * 0.45);
            let sync_active = sync.value_for_voice(voice, voices) >= 5.0;
            if sync_active && !self.modules[index].state.gate[voice] {
                self.modules[index].state.phase[voice] = 0.0;
            }
            self.modules[index].state.gate[voice] = sync_active;
            let phase = self.modules[index].state.phase[voice];
            let voice_pulse_width = (pulse_width
                + pulse_cv.value_for_voice(voice, voices) * pulse_amount)
                .clamp(0.02, 0.98);
            let value = match shape {
                1 => 4.0 * (phase - 0.5).abs() - 1.0,
                2 => phase * 2.0 - 1.0,
                3 => {
                    if phase < voice_pulse_width {
                        1.0
                    } else {
                        -1.0
                    }
                }
                _ => (phase * TAU).sin(),
            } * 5.0;
            output.set(voice, value);
            self.modules[index].state.phase[voice] = (phase + hz / self.sample_rate).fract();
        }
        self.set_output(index, "out", output);
    }

    fn render_noise(&mut self, index: usize) {
        let mut output = Signal::default();
        let seed = param(&self.modules[index].spec, "seed").round().max(0.0) as u64;
        if self.modules[index].state.noise_seed != seed {
            self.modules[index].state.noise_seed = seed;
            for voice in 0..MAX_VOICES {
                let mixed = (seed + 1)
                    .wrapping_add(voice as u64)
                    .wrapping_mul(0x9e3779b97f4a7c15);
                self.modules[index].state.noise_streams[voice] = mixed.max(1);
                self.modules[index].state.secondary[voice] = 0.0;
            }
        }
        let channels = param(&self.modules[index].spec, "voices")
            .round()
            .clamp(1.0, 16.0) as usize;
        for voice in 0..channels {
            let state = &mut self.modules[index].state.noise_streams[voice];
            *state ^= *state << 13;
            *state ^= *state >> 7;
            *state ^= *state << 17;
            let white = (*state as u32 as f32 / u32::MAX as f32 * 2.0 - 1.0) * 5.0;
            let pink = self.modules[index].state.secondary[voice] * 0.98 + white * 0.02;
            self.modules[index].state.secondary[voice] = pink;
            output.set(
                voice,
                if param(&self.modules[index].spec, "color") >= 0.5 {
                    pink * 4.0
                } else {
                    white
                },
            );
        }
        self.set_output(index, "out", output);
    }

    fn render_adsr(&mut self, index: usize) {
        let gate = self.input(index, "gate");
        let trigger = self.input(index, "trigger");
        let voices = gate.channels().max(trigger.channels());
        let attack = seconds_step(param(&self.modules[index].spec, "attack"), self.sample_rate);
        let decay = seconds_step(param(&self.modules[index].spec, "decay"), self.sample_rate);
        let release = seconds_step(
            param(&self.modules[index].spec, "release"),
            self.sample_rate,
        );
        let sustain = param(&self.modules[index].spec, "sustain").clamp(0.0, 1.0) * 10.0;
        let mut output = Signal::default();
        for voice in 0..voices {
            let active = gate.value_for_voice(voice, voices) >= 5.0;
            let retrigger = trigger.value_for_voice(voice, voices) >= 5.0;
            if retrigger || (active && !self.modules[index].state.gate[voice]) {
                self.modules[index].state.envelope[voice] = 0.0;
                self.modules[index].state.stage[voice] = 1;
            }
            if !active && self.modules[index].state.gate[voice] {
                self.modules[index].state.stage[voice] = 4;
            }
            let mut env = self.modules[index].state.envelope[voice];
            match self.modules[index].state.stage[voice] {
                1 => {
                    env = (env + attack).min(10.0);
                    if env >= 10.0 {
                        self.modules[index].state.stage[voice] = 2;
                    }
                }
                2 => {
                    env = (env - decay).max(sustain);
                    if env <= sustain {
                        self.modules[index].state.stage[voice] = 3;
                    }
                }
                3 => env = sustain,
                4 => {
                    env = (env - release).max(0.0);
                    if env <= 0.0 {
                        self.modules[index].state.stage[voice] = 0;
                    }
                }
                _ => env = 0.0,
            }
            self.modules[index].state.envelope[voice] = env;
            self.modules[index].state.gate[voice] = active;
            output.set(voice, env);
        }
        self.set_output(index, "out", output);
    }

    fn render_lfo(&mut self, index: usize) {
        let reset = self.input(index, "reset").value_for_voice(0, 1) >= 5.0;
        if reset {
            self.modules[index].state.phase[0] = 0.0;
        }
        let phase = self.modules[index].state.phase[0];
        let shape = param(&self.modules[index].spec, "shape") as i32;
        let mut value = match shape {
            1 => 4.0 * (phase - 0.5).abs() - 1.0,
            2 => phase * 2.0 - 1.0,
            3 => {
                if phase < 0.5 {
                    1.0
                } else {
                    -1.0
                }
            }
            4 => self.modules[index].state.secondary[0],
            _ => (phase * TAU).sin(),
        };
        let next = (phase
            + param(&self.modules[index].spec, "rate").clamp(0.01, 100.0) / self.sample_rate)
            .fract();
        if shape == 4 && next < phase {
            self.modules[index].state.noise ^= self.modules[index].state.noise << 13;
            self.modules[index].state.secondary[0] =
                self.modules[index].state.noise as u32 as f32 / u32::MAX as f32 * 2.0 - 1.0;
        }
        self.modules[index].state.phase[0] = next;
        let unipolar = param(&self.modules[index].spec, "unipolar") >= 0.5;
        if unipolar {
            value = value * 0.5 + 0.5;
        }
        self.set_output(
            index,
            "out",
            Signal::from_values(&[value * if unipolar { 10.0 } else { 5.0 }]),
        );
    }

    fn render_vca(&mut self, index: usize) {
        let input = self.input(index, "in");
        let cv = self.input(index, "cv");
        let voices = input.channels().max(cv.channels());
        let mut output = Signal::default();
        for voice in 0..voices {
            let mut gain = cv.value_for_voice(voice, voices).clamp(0.0, 10.0) / 10.0
                * param(&self.modules[index].spec, "gain");
            if param(&self.modules[index].spec, "mode") >= 0.5 {
                gain *= gain;
            }
            output.set(voice, input.value_for_voice(voice, voices) * gain);
        }
        self.set_output(index, "out", output);
    }

    fn render_filter(&mut self, index: usize) {
        let input = self.input(index, "in");
        let cv = self.input(index, "cutoff-cv");
        let voices = input.channels().max(cv.channels());
        let mut low = Signal::default();
        let mut band = Signal::default();
        let mut high = Signal::default();
        for voice in 0..voices {
            let cutoff = (param(&self.modules[index].spec, "cutoff")
                * 2.0_f32.powf(
                    cv.value_for_voice(voice, voices)
                        * param(&self.modules[index].spec, "cutoff-amount"),
                ))
            .clamp(10.0, self.sample_rate * 0.45);
            let coefficient = (TAU * cutoff / self.sample_rate).sin().clamp(0.0, 0.99);
            let resonance = param(&self.modules[index].spec, "resonance").clamp(0.0, 0.98);
            let hp = finite(
                input.value_for_voice(voice, voices)
                    - self.modules[index].state.phase[voice]
                    - resonance * self.modules[index].state.secondary[voice],
            )
            .clamp(-20.0, 20.0);
            self.modules[index].state.secondary[voice] =
                finite(self.modules[index].state.secondary[voice] + coefficient * hp)
                    .clamp(-20.0, 20.0);
            self.modules[index].state.phase[voice] = finite(
                self.modules[index].state.phase[voice]
                    + coefficient * self.modules[index].state.secondary[voice],
            )
            .clamp(-20.0, 20.0);
            low.set(voice, self.modules[index].state.phase[voice]);
            band.set(voice, self.modules[index].state.secondary[voice]);
            high.set(voice, hp);
        }
        self.set_output(index, "lowpass", low);
        self.set_output(index, "bandpass", band);
        self.set_output(index, "highpass", high);
    }

    fn render_mixer(&mut self, index: usize) {
        let mut left = 0.0;
        let mut right = 0.0;
        for channel in 0..4 {
            if param(&self.modules[index].spec, MIX_MUTES[channel]) < 0.5 {
                let input = self.input(index, MIX_INPUTS[channel]);
                let mono: f32 =
                    input.values().iter().copied().sum::<f32>() / input.channels() as f32;
                let level = param(&self.modules[index].spec, MIX_LEVELS[channel]);
                let pan = param(&self.modules[index].spec, MIX_PANS[channel]).clamp(-1.0, 1.0);
                left += mono * level * (1.0 - pan) * 0.5;
                right += mono * level * (1.0 + pan) * 0.5;
            }
        }
        self.set_output(index, "left", Signal::from_values(&[left]));
        self.set_output(index, "right", Signal::from_values(&[right]));
    }

    fn render_eq(&mut self, index: usize) {
        let input = self.input(index, "in");
        let mut output = Signal::default();
        let frequency =
            param(&self.modules[index].spec, "mid-frequency").clamp(20.0, self.sample_rate * 0.45);
        let gain_db = param(&self.modules[index].spec, "mid-gain").clamp(-24.0, 24.0);
        let q = param(&self.modules[index].spec, "q").clamp(0.1, 10.0);
        let omega = TAU * frequency / self.sample_rate;
        let cosine = omega.cos();
        let alpha = omega.sin() / (2.0 * q);
        let amplitude = 10.0_f32.powf(gain_db / 40.0);
        let a0 = 1.0 + alpha / amplitude;
        let b0 = (1.0 + alpha * amplitude) / a0;
        let b1 = -2.0 * cosine / a0;
        let b2 = (1.0 - alpha * amplitude) / a0;
        let a1 = -2.0 * cosine / a0;
        let a2 = (1.0 - alpha / amplitude) / a0;
        let low_gain = db_gain(param(&self.modules[index].spec, "low-gain"));
        let high_gain = db_gain(param(&self.modules[index].spec, "high-gain"));
        let low_alpha = (TAU * 200.0 / self.sample_rate).min(1.0);
        let high_alpha = (TAU * 5_000.0 / self.sample_rate).min(1.0);
        for voice in 0..input.channels() {
            let x = input.value_for_voice(voice, input.channels());
            let mid = finite(
                b0 * x
                    + b1 * self.modules[index].state.biquad_x1[voice]
                    + b2 * self.modules[index].state.biquad_x2[voice]
                    - a1 * self.modules[index].state.biquad_y1[voice]
                    - a2 * self.modules[index].state.biquad_y2[voice],
            );
            self.modules[index].state.biquad_x2[voice] = self.modules[index].state.biquad_x1[voice];
            self.modules[index].state.biquad_x1[voice] = x;
            self.modules[index].state.biquad_y2[voice] = self.modules[index].state.biquad_y1[voice];
            self.modules[index].state.biquad_y1[voice] = mid;

            self.modules[index].state.phase[voice] +=
                low_alpha * (mid - self.modules[index].state.phase[voice]);
            self.modules[index].state.secondary[voice] +=
                high_alpha * (mid - self.modules[index].state.secondary[voice]);
            let low = self.modules[index].state.phase[voice];
            let high = mid - self.modules[index].state.secondary[voice];
            output.set(
                voice,
                finite(mid + low * (low_gain - 1.0) + high * (high_gain - 1.0)),
            );
        }
        self.set_output(index, "out", output);
    }

    fn render_waveshaper(&mut self, index: usize) {
        let input = self.input(index, "in");
        let drive = param(&self.modules[index].spec, "drive").clamp(0.0, 20.0);
        let symmetry = param(&self.modules[index].spec, "symmetry").clamp(-1.0, 1.0) * 5.0;
        let curve = param(&self.modules[index].spec, "curve").clamp(0.1, 5.0);
        let mix = param(&self.modules[index].spec, "mix").clamp(0.0, 1.0);
        let mut output = Signal::default();
        for voice in 0..input.channels() {
            let dry = input.value_for_voice(voice, input.channels());
            let shaped = ((dry + symmetry) / 5.0 * drive.max(0.01)).tanh();
            let wet = shaped.signum() * shaped.abs().powf(curve) * 5.0;
            output.set(voice, dry * (1.0 - mix) + wet * mix);
        }
        self.set_output(index, "out", output);
    }

    fn render_attenuverter(&mut self, index: usize) {
        let input = self.input(index, "in");
        let amount = param(&self.modules[index].spec, "amount").clamp(-2.0, 2.0);
        let offset = param(&self.modules[index].spec, "offset").clamp(-10.0, 10.0);
        let mut output = Signal::default();
        for voice in 0..input.channels() {
            output.set(
                voice,
                input.value_for_voice(voice, input.channels()) * amount + offset,
            );
        }
        self.set_output(index, "out", output);
    }

    fn render_arpeggiator(&mut self, index: usize) {
        let pitches = self.input(index, "pitch");
        let gates = self.input(index, "gate");
        let external_clock = self.has_input(index, "clock");
        let clock = self.input(index, "clock").value_for_voice(0, 1) >= 5.0;
        let previous = self.modules[index].state.gate[0];
        let mut internal_tick = false;
        if !external_clock {
            let phase = self.modules[index].state.phase[0];
            let next = (phase
                + param(&self.modules[index].spec, "rate").clamp(0.25, 20.0) / self.sample_rate)
                .fract();
            internal_tick = next < phase;
            self.modules[index].state.phase[0] = next;
        }
        let tick = if external_clock {
            clock && !previous
        } else {
            internal_tick
        };
        let reset = self.input(index, "reset").value_for_voice(0, 1) >= 5.0;
        if reset {
            self.modules[index].state.secondary[0] = 0.0;
        }
        let mut active_count = 0usize;
        for voice in 0..gates.channels() {
            if gates.value_for_voice(voice, gates.channels()) >= 5.0 {
                active_count += 1;
            }
        }
        let octaves = param(&self.modules[index].spec, "octaves")
            .round()
            .clamp(1.0, 4.0) as usize;
        let total = active_count.saturating_mul(octaves).max(1);
        let mode = param(&self.modules[index].spec, "mode").round() as usize;
        let sequence_length = if mode == 2 && total > 1 {
            total * 2 - 2
        } else {
            total
        };
        if tick && active_count > 0 {
            self.modules[index].state.secondary[0] =
                (self.modules[index].state.secondary[0] + 1.0) % sequence_length as f32;
        }
        self.modules[index].state.gate[0] = clock;
        let step = self.modules[index].state.secondary[0] as usize;
        let sequence_slot = match mode {
            1 => total - 1 - step % total,
            2 if total > 1 => {
                let position = step % sequence_length;
                if position < total {
                    position
                } else {
                    sequence_length - position
                }
            }
            3 => {
                if tick {
                    let state = &mut self.modules[index].state.noise;
                    *state ^= *state << 13;
                    *state ^= *state >> 7;
                    *state ^= *state << 17;
                }
                self.modules[index].state.noise as usize % total
            }
            _ => step % total,
        };
        let voice_position = sequence_slot % active_count.max(1);
        let octave = sequence_slot / active_count.max(1);
        let mut seen = 0usize;
        let mut slot = 0usize;
        for voice in 0..gates.channels() {
            if gates.value_for_voice(voice, gates.channels()) >= 5.0 {
                if seen == voice_position {
                    slot = voice;
                    break;
                }
                seen += 1;
            }
        }
        let velocity = self
            .input(index, "velocity")
            .value_for_voice(slot, pitches.channels());
        let gate_length = param(&self.modules[index].spec, "gate-length").clamp(0.05, 0.95);
        let gate_active = if external_clock {
            self.modules[index].state.phase[1] += 1.0;
            if tick {
                let period = self.modules[index].state.phase[1].max(1.0);
                self.modules[index].state.phase[1] = 0.0;
                self.modules[index].state.envelope[0] = period * gate_length;
            }
            let active = self.modules[index].state.envelope[0] > 0.0;
            self.modules[index].state.envelope[0] =
                (self.modules[index].state.envelope[0] - 1.0).max(0.0);
            active
        } else {
            self.modules[index].state.phase[0] < gate_length
        };
        self.set_output(
            index,
            "pitch",
            Signal::from_values(&[
                pitches.value_for_voice(slot, pitches.channels()) + octave as f32
            ]),
        );
        self.set_output(index, "velocity", Signal::from_values(&[velocity]));
        self.set_output(
            index,
            "gate",
            Signal::from_values(&[if active_count > 0 && gate_active {
                10.0
            } else {
                0.0
            }]),
        );
        self.set_output(
            index,
            "trigger",
            Signal::from_values(&[if tick { 10.0 } else { 0.0 }]),
        );
    }

    fn set_output(&mut self, index: usize, port: &str, signal: Signal) {
        if let Some(output) = self.modules[index].outputs.get_mut(port) {
            *output = signal;
        }
    }

    fn smooth_parameters(&mut self, index: usize) {
        let module = &mut self.modules[index];
        for (name, current) in &mut module.spec.parameters {
            let target = module.targets.get(name).copied().unwrap_or(*current);
            *current = finite(*current + (target - *current) * 0.0025);
            if (target - *current).abs() < 1e-6 {
                *current = target;
            }
        }
    }

    fn input(&self, index: usize, port: &str) -> Signal {
        self.cables
            .iter()
            .find(|cable| {
                cable.target_module == self.modules[index].spec.id && cable.target_port == port
            })
            .and_then(|cable| {
                self.index
                    .get(&cable.source_module)
                    .map(|source| (*source, &cable.source_port))
            })
            .and_then(|(source, source_port)| {
                self.modules[source].outputs.get(source_port).copied()
            })
            .unwrap_or_default()
    }

    fn has_input(&self, index: usize, port: &str) -> bool {
        self.cables.iter().any(|cable| {
            cable.target_module == self.modules[index].spec.id && cable.target_port == port
        })
    }

    fn apply_commands(&mut self) {
        while let Some(command) = self.commands.pop_front() {
            match command {
                Command::Parameter {
                    module,
                    parameter,
                    value,
                } => {
                    if let Some(index) = self.index.get(&module) {
                        self.modules[*index]
                            .targets
                            .insert(parameter, finite(value));
                    }
                }
            }
        }
    }

    fn validate_cable(&self, cable: &Cable) -> Result<(), GraphError> {
        let source = *self
            .index
            .get(&cable.source_module)
            .ok_or_else(|| GraphError::UnknownModule(cable.source_module.clone()))?;
        let target = *self
            .index
            .get(&cable.target_module)
            .ok_or_else(|| GraphError::UnknownModule(cable.target_module.clone()))?;
        if !outputs(&self.modules[source].spec.kind).contains(&cable.source_port.as_str())
            && !dynamic_output(&self.modules[source].spec.kind, &cable.source_port)
        {
            return Err(GraphError::UnknownPort {
                module: cable.source_module.clone(),
                port: cable.source_port.clone(),
            });
        }
        if !inputs(&self.modules[target].spec.kind).contains(&cable.target_port.as_str())
            && !dynamic_input(&self.modules[target].spec.kind, &cable.target_port)
        {
            return Err(GraphError::UnknownPort {
                module: cable.target_module.clone(),
                port: cable.target_port.clone(),
            });
        }
        Ok(())
    }

    fn compile(&mut self) -> Result<(), GraphError> {
        let mut incoming = vec![0usize; self.modules.len()];
        let mut outgoing = vec![Vec::new(); self.modules.len()];
        for cable in &self.cables {
            let source = self.index[&cable.source_module];
            let target = self.index[&cable.target_module];
            if self.modules[source].spec.kind == ModuleKind::FeedbackDelay {
                continue;
            }
            outgoing[source].push(target);
            incoming[target] += 1;
        }
        let mut queue: VecDeque<usize> = incoming
            .iter()
            .enumerate()
            .filter(|(_, degree)| **degree == 0)
            .map(|(index, _)| index)
            .collect();
        let mut order = Vec::with_capacity(self.modules.len());
        while let Some(index) = queue.pop_front() {
            order.push(index);
            for target in &outgoing[index] {
                incoming[*target] -= 1;
                if incoming[*target] == 0 {
                    queue.push_back(*target);
                }
            }
        }
        if order.len() != self.modules.len() {
            return Err(GraphError::InstantaneousCycle);
        }
        self.order = order;
        Ok(())
    }
}

#[wasm_bindgen]
pub struct WasmEngine {
    inner: Engine,
    left: Box<[f32; 128]>,
    right: Box<[f32; 128]>,
}

#[wasm_bindgen]
impl WasmEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(sample_rate: f32) -> Self {
        Self {
            inner: Engine::new(sample_rate),
            left: Box::new([0.0; 128]),
            right: Box::new([0.0; 128]),
        }
    }

    pub fn load_patch(&mut self, json: &str) -> Result<(), JsValue> {
        let patch: PatchGraph = serde_json::from_str(json)
            .map_err(|error| JsValue::from_str(&format!("Invalid Patch: {error}")))?;
        let mut engine = Engine::new(self.inner.sample_rate);
        for module in patch.modules {
            engine.add_module(module).map_err(graph_js)?;
        }
        for cable in patch.cables {
            engine.connect(cable).map_err(graph_js)?;
        }
        self.inner = engine;
        Ok(())
    }

    pub fn set_parameter(
        &mut self,
        module: &str,
        parameter: &str,
        value: f32,
    ) -> Result<(), JsValue> {
        self.inner
            .queue_parameter(module, parameter, value)
            .map_err(graph_js)
    }
    pub fn set_muted(&mut self, muted: bool) {
        self.inner.set_muted(muted);
    }
    pub fn midi(&mut self, module: &str, status: u8, data1: u8, data2: u8) -> Result<(), JsValue> {
        let message = match status {
            0xf8 => MidiMessage::Clock,
            0xfa => MidiMessage::Start,
            0xfc => MidiMessage::Stop,
            _ => match status & 0xf0 {
                0x90 if data2 > 0 => MidiMessage::NoteOn {
                    note: data1,
                    velocity: data2,
                },
                0x80 | 0x90 => MidiMessage::NoteOff { note: data1 },
                0xb0 if data1 == 64 => MidiMessage::Sustain(data2 >= 64),
                0xb0 if data1 == 1 => MidiMessage::ModWheel(data2),
                0xd0 => MidiMessage::ChannelPressure(data1),
                0xe0 => MidiMessage::PitchBend(
                    (((data2 as u16) << 7 | data1 as u16) as f32 - 8192.0) / 8192.0,
                ),
                _ => return Ok(()),
            },
        };
        self.inner.midi(module, message).map_err(graph_js)
    }
    pub fn render_quantum(&mut self) {
        self.inner.render_into(&mut *self.left, &mut *self.right);
    }

    pub fn left_ptr(&self) -> *const f32 {
        self.left.as_ptr()
    }

    pub fn right_ptr(&self) -> *const f32 {
        self.right.as_ptr()
    }
    pub fn scope_a_ptr(&self) -> *const f32 {
        self.inner.scope_a.as_ptr()
    }
    pub fn scope_b_ptr(&self) -> *const f32 {
        self.inner.scope_b.as_ptr()
    }
    pub fn scope_count(&self) -> usize {
        self.inner.scope_a.len() / 128
    }
    pub fn peak(&self) -> f32 {
        self.inner.peak()
    }
    pub fn cpu_load(&self) -> f32 {
        self.inner.cpu_load()
    }
}

fn graph_js(error: GraphError) -> JsValue {
    JsValue::from_str(&format!("{error:?}"))
}
fn finite(value: f32) -> f32 {
    if value.is_finite() { value } else { 0.0 }
}
fn limiter(value: f32) -> f32 {
    value.clamp(-1.0, 1.0).tanh()
}
fn sum_signal(signal: Signal) -> f32 {
    signal.values().iter().copied().sum::<f32>() / (signal.channels() as f32).sqrt()
}
fn seconds_step(seconds: f32, sample_rate: f32) -> f32 {
    10.0 / (seconds.max(0.001) * sample_rate)
}
fn db_gain(db: f32) -> f32 {
    10.0_f32.powf(db.clamp(-24.0, 24.0) / 20.0)
}

#[cfg(target_arch = "wasm32")]
fn instant_now() -> f64 {
    js_sys::Date::now()
}
#[cfg(not(target_arch = "wasm32"))]
fn instant_now() -> f64 {
    0.0
}

fn param(spec: &ModuleSpec, name: &str) -> f32 {
    spec.parameters.get(name).copied().unwrap_or(0.0)
}

fn defaults(kind: &ModuleKind) -> HashMap<String, f32> {
    let values: &[(&str, f32)] = match kind {
        ModuleKind::Vco => &[
            ("frequency", 261.626),
            ("shape", 0.0),
            ("fm-amount", 0.2),
            ("pulse-width", 0.5),
            ("pulse-width-amount", 0.1),
        ],
        ModuleKind::Noise => &[("color", 0.0), ("voices", 1.0), ("seed", 1.0)],
        ModuleKind::Adsr => &[
            ("attack", 0.01),
            ("decay", 0.2),
            ("sustain", 0.7),
            ("release", 0.4),
        ],
        ModuleKind::Lfo => &[("rate", 2.0), ("shape", 0.0), ("unipolar", 0.0)],
        ModuleKind::Vca => &[("gain", 1.0), ("mode", 0.0)],
        ModuleKind::MultimodeFilter => &[
            ("cutoff", 1_000.0),
            ("resonance", 0.1),
            ("cutoff-amount", 0.1),
        ],
        ModuleKind::Mixer => &[
            ("level-1", 1.0),
            ("level-2", 1.0),
            ("level-3", 1.0),
            ("level-4", 1.0),
            ("pan-1", 0.0),
            ("pan-2", 0.0),
            ("pan-3", 0.0),
            ("pan-4", 0.0),
        ],
        ModuleKind::ParametricEq => &[
            ("low-gain", 0.0),
            ("mid-gain", 0.0),
            ("high-gain", 0.0),
            ("mid-frequency", 1_000.0),
            ("q", 1.0),
        ],
        ModuleKind::Waveshaper => &[
            ("drive", 1.0),
            ("symmetry", 0.0),
            ("curve", 1.0),
            ("mix", 1.0),
        ],
        ModuleKind::Attenuverter => &[("amount", 1.0), ("offset", 0.0)],
        ModuleKind::Arpeggiator => &[
            ("mode", 0.0),
            ("octaves", 1.0),
            ("gate-length", 0.5),
            ("rate", 4.0),
        ],
        ModuleKind::AudioOutput => &[("gain", 0.8), ("mute", 0.0)],
        _ => &[],
    };
    values
        .iter()
        .map(|(name, value)| ((*name).into(), *value))
        .collect()
}

fn inputs(kind: &ModuleKind) -> &'static [&'static str] {
    match kind {
        ModuleKind::Vco => &["pitch", "fm", "pulse-width", "sync"],
        ModuleKind::Adsr => &["gate", "trigger"],
        ModuleKind::Lfo => &["reset"],
        ModuleKind::Arpeggiator => &["pitch", "velocity", "gate", "clock", "reset"],
        ModuleKind::Vca => &["in", "cv"],
        ModuleKind::MultimodeFilter => &["in", "cutoff-cv"],
        ModuleKind::ParametricEq
        | ModuleKind::Waveshaper
        | ModuleKind::Attenuverter
        | ModuleKind::FeedbackDelay
        | ModuleKind::VoiceSplit => &["in"],
        ModuleKind::Scope => &["a", "b", "trigger"],
        ModuleKind::AudioOutput => &["left", "right"],
        _ => &[],
    }
}
fn outputs(kind: &ModuleKind) -> &'static [&'static str] {
    match kind {
        ModuleKind::MidiInput | ModuleKind::ScreenKeyboard => &[
            "pitch",
            "velocity",
            "gate",
            "trigger",
            "pitch-bend",
            "mod-wheel",
            "pressure",
            "clock",
            "start",
            "stop",
        ],
        ModuleKind::Vco
        | ModuleKind::Noise
        | ModuleKind::Adsr
        | ModuleKind::Lfo
        | ModuleKind::Vca
        | ModuleKind::ParametricEq
        | ModuleKind::Waveshaper
        | ModuleKind::Attenuverter
        | ModuleKind::FeedbackDelay
        | ModuleKind::VoiceMerge => &["out"],
        ModuleKind::Arpeggiator => &["pitch", "velocity", "gate", "trigger"],
        ModuleKind::MultimodeFilter => &["lowpass", "bandpass", "highpass"],
        ModuleKind::Mixer => &["left", "right"],
        _ => &[],
    }
}
fn dynamic_input(kind: &ModuleKind, port: &str) -> bool {
    matches!(kind, ModuleKind::Mixer) && port.starts_with("in-")
        || matches!(kind, ModuleKind::VoiceMerge) && port.starts_with("voice-")
}
fn dynamic_output(kind: &ModuleKind, port: &str) -> bool {
    matches!(kind, ModuleKind::VoiceSplit) && port.starts_with("voice-")
}
fn initial_outputs(kind: &ModuleKind) -> HashMap<String, Signal> {
    let mut result: HashMap<String, Signal> = outputs(kind)
        .iter()
        .map(|port| ((*port).into(), Signal::default()))
        .collect();
    if matches!(kind, ModuleKind::VoiceSplit) {
        for port in VOICE_PORTS {
            result.insert(port.into(), Signal::default());
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn midi_pitch_uses_c4_as_zero_volts() {
        let mut midi = MidiVoiceAllocator::default();
        midi.handle(MidiMessage::NoteOn {
            note: 72,
            velocity: 127,
        });
        assert_eq!(midi.pitch().values()[0], 1.0);
    }
    #[test]
    fn limiter_never_emits_non_finite_values() {
        assert_eq!(finite(f32::NAN), 0.0);
        assert!(limiter(f32::MAX).is_finite());
    }

    #[test]
    fn adsr_reaches_and_holds_its_sustain_stage() {
        let mut engine = Engine::new(48_000.0);
        engine
            .add_module(ModuleSpec::new("keys", ModuleKind::ScreenKeyboard))
            .unwrap();
        let mut envelope = ModuleSpec::new("env", ModuleKind::Adsr);
        envelope.parameters.insert("attack".into(), 0.005);
        envelope.parameters.insert("decay".into(), 0.05);
        envelope.parameters.insert("sustain".into(), 0.4);
        engine.add_module(envelope).unwrap();
        engine
            .connect(Cable::new("keys", "gate", "env", "gate"))
            .unwrap();
        engine
            .connect(Cable::new("keys", "trigger", "env", "trigger"))
            .unwrap();
        engine
            .midi(
                "keys",
                MidiMessage::NoteOn {
                    note: 60,
                    velocity: 100,
                },
            )
            .unwrap();
        for _ in 0..120 {
            engine.render_quantum(128);
        }
        let env = engine.modules[engine.index["env"]].outputs["out"].values()[0];
        assert!(
            (env - 4.0).abs() < 0.02,
            "expected sustain near 4 V, got {env}"
        );
    }

    #[test]
    fn arpeggiator_advances_on_its_internal_clock() {
        let mut engine = Engine::new(48_000.0);
        engine
            .add_module(ModuleSpec::new("keys", ModuleKind::ScreenKeyboard))
            .unwrap();
        let mut arpeggiator = ModuleSpec::new("arp", ModuleKind::Arpeggiator);
        arpeggiator.parameters.insert("rate".into(), 20.0);
        engine.add_module(arpeggiator).unwrap();
        engine
            .connect(Cable::new("keys", "pitch", "arp", "pitch"))
            .unwrap();
        engine
            .connect(Cable::new("keys", "velocity", "arp", "velocity"))
            .unwrap();
        engine
            .connect(Cable::new("keys", "gate", "arp", "gate"))
            .unwrap();
        engine
            .midi(
                "keys",
                MidiMessage::NoteOn {
                    note: 60,
                    velocity: 100,
                },
            )
            .unwrap();
        engine
            .midi(
                "keys",
                MidiMessage::NoteOn {
                    note: 64,
                    velocity: 100,
                },
            )
            .unwrap();
        for _ in 0..24 {
            engine.render_quantum(128);
        }
        let step = engine.modules[engine.index["arp"]].state.secondary[0];
        assert!(step > 0.0, "internal clock did not advance the Arpeggiator");
    }

    #[test]
    fn arpeggiator_up_down_traverses_both_directions() {
        let mut engine = Engine::new(48_000.0);
        engine
            .add_module(ModuleSpec::new("keys", ModuleKind::ScreenKeyboard))
            .unwrap();
        let mut arpeggiator = ModuleSpec::new("arp", ModuleKind::Arpeggiator);
        arpeggiator.parameters.insert("rate".into(), 20.0);
        arpeggiator.parameters.insert("mode".into(), 2.0);
        engine.add_module(arpeggiator).unwrap();
        engine
            .connect(Cable::new("keys", "pitch", "arp", "pitch"))
            .unwrap();
        engine
            .connect(Cable::new("keys", "gate", "arp", "gate"))
            .unwrap();
        for note in [60, 64, 67] {
            engine
                .midi(
                    "keys",
                    MidiMessage::NoteOn {
                        note,
                        velocity: 100,
                    },
                )
                .unwrap();
        }
        let arp = engine.index["arp"];
        let mut pitches = Vec::new();
        for _ in 0..12_000 {
            engine.render_quantum(1);
            if engine.modules[arp].outputs["trigger"].values()[0] >= 5.0 {
                pitches.push(engine.modules[arp].outputs["pitch"].values()[0]);
                if pitches.len() == 4 {
                    break;
                }
            }
        }
        assert_eq!(pitches.len(), 4);
        assert!(pitches[0] < pitches[1]);
        assert!(pitches[1] > pitches[2]);
        assert!(pitches[2] > pitches[3]);
    }

    #[test]
    fn noise_streams_are_independent_and_repeatable_per_voice() {
        let make_engine = || {
            let mut engine = Engine::new(48_000.0);
            let mut noise = ModuleSpec::new("noise", ModuleKind::Noise);
            noise.parameters.insert("seed".into(), 42.0);
            noise.parameters.insert("voices".into(), 2.0);
            engine.add_module(noise).unwrap();
            engine
        };
        let mut first = make_engine();
        let mut second = make_engine();
        first.render_quantum(1);
        second.render_quantum(1);
        let a = first.modules[first.index["noise"]].outputs["out"].values();
        let b = second.modules[second.index["noise"]].outputs["out"].values();
        assert_eq!(a, b);
        assert_ne!(a[0], a[1]);
    }

    #[test]
    fn scopes_write_to_independent_telemetry_slots() {
        let mut engine = Engine::new(48_000.0);
        engine
            .add_module(ModuleSpec::new("vco", ModuleKind::Vco))
            .unwrap();
        engine
            .add_module(ModuleSpec::new("lfo", ModuleKind::Lfo))
            .unwrap();
        engine
            .add_module(ModuleSpec::new("scope-a", ModuleKind::Scope))
            .unwrap();
        engine
            .add_module(ModuleSpec::new("scope-b", ModuleKind::Scope))
            .unwrap();
        engine
            .connect(Cable::new("vco", "out", "scope-a", "a"))
            .unwrap();
        engine
            .connect(Cable::new("lfo", "out", "scope-b", "a"))
            .unwrap();
        engine.render_quantum(128);
        assert_ne!(&engine.scope_a[..128], &engine.scope_a[128..256]);
    }
}
