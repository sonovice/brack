use approx::assert_abs_diff_eq;
use rack_dsp::{
    Cable, Engine, GraphError, MAX_VOICES, MidiMessage, MidiVoiceAllocator, ModuleKind, ModuleSpec,
    Signal,
};

#[test]
fn signal_broadcasts_mono_and_zero_fills_missing_polyphonic_channels() {
    let mono = Signal::from_values(&[2.5]);
    assert_eq!(mono.value_for_voice(12, 16), 2.5);

    let poly = Signal::from_values(&[1.0, 2.0]);
    assert_eq!(poly.value_for_voice(1, 4), 2.0);
    assert_eq!(poly.value_for_voice(3, 4), 0.0);
    assert_eq!(poly.channels(), 2);
    assert_eq!(MAX_VOICES, 16);
}

#[test]
fn midi_allocator_uses_lowest_slot_sustains_and_steals_oldest_voice() {
    let mut voices = MidiVoiceAllocator::default();
    voices.handle(MidiMessage::NoteOn {
        note: 60,
        velocity: 64,
    });
    voices.handle(MidiMessage::NoteOn {
        note: 64,
        velocity: 127,
    });
    assert_eq!(voices.pitch().values()[0], 0.0);
    assert_abs_diff_eq!(voices.pitch().values()[1], 4.0 / 12.0, epsilon = 1e-6);
    assert_eq!(voices.gate().values()[0], 10.0);
    assert_eq!(voices.trigger().values()[1], 10.0);
    assert_abs_diff_eq!(
        voices.velocity().values()[0],
        64.0 / 127.0 * 10.0,
        epsilon = 1e-6
    );

    voices.advance_sample();
    assert_eq!(voices.trigger().values()[1], 0.0);
    voices.handle(MidiMessage::Sustain(true));
    voices.handle(MidiMessage::NoteOff { note: 60 });
    assert_eq!(voices.gate().values()[0], 10.0);
    voices.handle(MidiMessage::Sustain(false));
    assert_eq!(voices.gate().values()[0], 0.0);

    for note in 0..MAX_VOICES as u8 {
        voices.handle(MidiMessage::NoteOn {
            note: note + 20,
            velocity: 100,
        });
    }
    voices.handle(MidiMessage::NoteOn {
        note: 100,
        velocity: 100,
    });
    assert!(voices.active_notes().contains(&100));
    assert_eq!(voices.active_notes().len(), MAX_VOICES);
}

#[test]
fn midi_allocator_latches_pitch_and_velocity_after_note_off() {
    let mut voices = MidiVoiceAllocator::default();
    voices.handle(MidiMessage::NoteOn {
        note: 67,
        velocity: 96,
    });
    assert!((voices.pitch().values()[0] - 7.0 / 12.0).abs() < 1e-6);
    assert!((voices.velocity().values()[0] - 96.0 / 127.0 * 10.0).abs() < 1e-6);

    voices.advance_sample();
    voices.handle(MidiMessage::NoteOff { note: 67 });

    assert_eq!(voices.gate().values()[0], 0.0);
    assert!((voices.pitch().values()[0] - 7.0 / 12.0).abs() < 1e-6);
    assert!((voices.velocity().values()[0] - 96.0 / 127.0 * 10.0).abs() < 1e-6);
}

#[test]
fn graph_enforces_input_cardinality_and_rejects_instantaneous_cycles() {
    let mut engine = Engine::new(48_000.0);
    engine
        .add_module(ModuleSpec::new("a", ModuleKind::Vco))
        .unwrap();
    engine
        .add_module(ModuleSpec::new("b", ModuleKind::Vca))
        .unwrap();
    engine
        .add_module(ModuleSpec::new("c", ModuleKind::Vca))
        .unwrap();
    engine.connect(Cable::new("a", "out", "b", "in")).unwrap();

    assert_eq!(
        engine.connect(Cable::new("c", "out", "b", "in")),
        Err(GraphError::InputOccupied {
            module: "b".into(),
            port: "in".into(),
        })
    );

    engine.connect(Cable::new("b", "out", "c", "in")).unwrap();
    assert_eq!(
        engine.connect(Cable::new("c", "out", "a", "fm")),
        Err(GraphError::InstantaneousCycle)
    );
}

#[test]
fn a_cycle_is_legal_when_it_contains_a_one_sample_feedback_delay() {
    let mut engine = Engine::new(48_000.0);
    engine
        .add_module(ModuleSpec::new("vca", ModuleKind::Vca))
        .unwrap();
    engine
        .add_module(ModuleSpec::new("delay", ModuleKind::FeedbackDelay))
        .unwrap();
    engine
        .connect(Cable::new("vca", "out", "delay", "in"))
        .unwrap();
    engine
        .connect(Cable::new("delay", "out", "vca", "cv"))
        .unwrap();
}

#[test]
fn parameter_commands_are_applied_atomically_at_quantum_boundaries() {
    let mut engine = Engine::new(48_000.0);
    engine
        .add_module(ModuleSpec::new("osc", ModuleKind::Vco))
        .unwrap();
    engine.queue_parameter("osc", "frequency", 880.0).unwrap();
    assert_eq!(engine.parameter("osc", "frequency"), Some(261.626));
    engine.render_quantum(128);
    assert_eq!(engine.parameter("osc", "frequency"), Some(880.0));
}

#[test]
fn output_is_finite_under_extreme_values() {
    let mut engine = Engine::new(48_000.0);
    let mut output = ModuleSpec::new("output", ModuleKind::AudioOutput);
    output.parameters.insert("gain".into(), f32::INFINITY);
    engine.add_module(output).unwrap();
    let rendered = engine.render_quantum(128);
    assert!(rendered.left.iter().all(|sample| sample.is_finite()));
    assert!(rendered.right.iter().all(|sample| sample.is_finite()));
}
