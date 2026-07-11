# Plan: Browserbasierter modularer Synthesizer

## 1. Ziel

Gebaut wird eine desktop-orientierte Modular-Synth-Workstation im Browser. Eine Person platziert Module in einem Rack, verbindet sie mit Kabeln, steuert sie über Web MIDI oder eine Bildschirmtastatur und hört das Ergebnis in Echtzeit. Der MVP benötigt weder Benutzerkonto noch Backend oder Kollaboration.

Der MVP gilt als erreicht, wenn sich ein polyphoner MIDI-Patch aus Oszillator, Filter, Hüllkurve und VCA aufbauen, spielen, verändern, lokal speichern, exportieren und wieder laden lässt und die definierte Referenzlast ohne Audioaussetzer verarbeitet wird.

Granularsynthese ist die erste größere Erweiterung nach dem MVP. Mobile Bedienung, DAW-Plug-ins, Cloud-Synchronisation und Mehrbenutzerbetrieb sind nicht Teil des MVP.

## 2. Festgelegter Technologie-Stack

- UI: SolidJS, TypeScript und Vite.
- DSP: Rust, kompiliert zu WebAssembly.
- Audio: ein zentraler `AudioWorklet`, der den vollständigen DSP-Graphen besitzt.
- MIDI: Web MIDI am Systemrand; MIDI-Ereignisse werden im MIDI-Input-Modul in Patch-Signale übersetzt.
- Lokale Daten: IndexedDB für Autosave und zuletzt geöffnete Patches.
- Austauschformat: versioniertes, menschenlesbares JSON, Dateiendung `.rack.json`.
- Tests: Rust-Unit- und DSP-Referenztests, TypeScript-Unit-Tests sowie Browser-End-to-End-Tests.

Der MVP führt keine eigene Browser-Kompatibilitätsmatrix. Er verwendet die benötigten standardisierten APIs direkt und zeigt bei fehlendem Web MIDI eine Bildschirmtastatur als Fallback.

## 3. Laufzeitarchitektur

### Main Thread

SolidJS verwaltet Rack, Modulauswahl, Interaktion, Undo/Redo und Persistenz. Module werden als DOM-Elemente gerendert; alle Kabel liegen in einer gemeinsamen Canvas-Schicht, damit große Patches nicht für jedes Kabel zusätzliche DOM-Knoten benötigen.

Der Main Thread erzeugt ausschließlich Steuerbefehle. Er berechnet kein Audio und liest keine samplegenauen Signalwerte. Pegel- und Scope-Daten kommen gedrosselt als Messwerte aus dem Worklet zurück.

### AudioWorklet und WebAssembly

Ein dünner JavaScript-Wrapper instanziert den Rust/WASM-DSP-Kern im AudioWorklet. Der Kern besitzt:

- Modulinstanzen und ihren DSP-Zustand,
- den kompilierten Ausführungsplan des Graphen,
- vorallokierte Signalpuffer,
- Parameter-Smoothing,
- MIDI-abgeleitete Voice-Zustände,
- Metering- und Diagnosezähler.

Graphänderungen werden als geordnete, versionierte Befehle übertragen und nur an einer Render-Quantum-Grenze atomar angewendet. Kabel- und Parameteränderungen werden kurz geglättet, damit Bedienung während des Spielens keine Klicks erzeugt. Der steady-state Audio-Pfad allokiert keinen Heap-Speicher.

Der MVP hängt nicht von `SharedArrayBuffer` ab. Steuerbefehle laufen über den `MessagePort`; dadurch erfordert das Deployment keine Cross-Origin-Isolation. Ein Shared-Memory-Transport bleibt eine spätere, messwertgetriebene Optimierung.

### Graphregeln

- Ein Modul darf mehrere getrennte Input-Ports besitzen.
- Jeder Input-Port akzeptiert höchstens ein Kabel.
- Ein Output-Port darf beliebig viele Kabel speisen.
- Summierung geschieht explizit in Mixer-Modulen.
- Instantane Zyklen werden beim Verbinden zurückgewiesen.
- Feedback ist zulässig, wenn jeder Zyklus einen Feedback-Delay von genau einem Sample enthält.
- Entfernte oder unbekannte Module werden beim Laden als Platzhalter erhalten, damit der Patch nicht zerstört wird.

## 4. Signal- und Polyphoniemodell

Jedes Kabel transportiert ein Signal mit 1 bis 16 Voice Channels. Jeder Kanal besitzt volle Audio-Rate und samplegenaue Semantik. Audio, Modulation, Pitch, Velocity, Gate, Trigger und Clock verwenden dasselbe Puffermodell.

Die virtuelle Spannungsnorm lautet:

- Pitch: 1 V/Oktave, C4 = 0 V.
- Audio und bipolare Modulation: nominal -5 V bis +5 V.
- Unipolare Modulation: 0 V bis 10 V.
- Gate, Trigger und Clock: 0 V inaktiv, 10 V aktiv.

Normale Module erzeugen so viele Voice Channels wie ihr größter polyphoner Eingang. Ein monophoner Eingang wird über alle Stimmen repliziert. Fehlen bei einem mehrkanaligen Eingang höhere Kanäle, liefern diese 0 V. Spezielle Voice-Module dürfen Kanalzahlen bewusst ändern.

Audio ist pro Voice Channel mono. Stereo wird über getrennte linke und rechte Module-Ports dargestellt. Ist am Audio-Output nur links verbunden, wird links auf rechts gespiegelt.

## 5. MIDI-Verhalten

Jede MIDI-Input-Modulinstanz wählt genau einen MIDI-Geräteport und einen Kanal von 1 bis 16 oder `Omni`. Mehrere Geräte oder Kanal-Splits werden durch mehrere Modulinstanzen aufgebaut.

Die Notenzuweisung verwendet 16 stabile Voice Slots:

- Die niedrigste freie Voice wird zuerst vergeben.
- Sind alle Voices belegt, wird die älteste aktive Note gestohlen.
- Note-off beendet nur die zugehörige Voice.
- Gate bleibt während der gehaltenen oder per Sustain gehaltenen Note bei 10 V.
- Trigger erzeugt bei jedem Note-on einen kurzen 10-V-Impuls.
- Pitch, Velocity, Pitch Bend, Mod Wheel und Channel Pressure stehen als Signalausgänge bereit.
- Sustain Pedal beeinflusst die Gates.
- MIDI Clock, Start und Stop stehen als Clock-/Trigger-Ausgänge bereit.

Die Bildschirmtastatur speist denselben internen MIDI-Eingangspfad, damit sie keine zweite Notenlogik erzeugt.

## 6. MVP-Modulkatalog

### Ein- und Ausgabe

- **MIDI Input**: Geräteport, Kanal/Omni, 16-Voice-Allokation und die oben definierten Ausgänge.
- **Audio Output**: L/R-Eingänge, Master Gain, Mute, Peak Meter, DC-Sperre und Schutz-Limiter.
- **Screen Keyboard**: UI-Instrument mit Computer-Tastatur, Oktavwahl und Velocity-Regler.

### Quellen

- **VCO**: Sinus, Dreieck, Sägezahn und Puls; Pitch, FM, Pulsbreite und Hard Sync; polyphon.
- **Noise**: White und Pink Noise; unabhängige, deterministisch seedbare Streams pro Voice.

### Steuerung

- **ADSR Envelope**: Gate- und Trigger-Eingang, retriggerbar, polyphon.
- **LFO**: Sinus, Dreieck, Sägezahn, Rechteck und Sample-and-Hold; Reset und unipolar/bipolar.
- **Arpeggiator**: polyphone Pitch-/Velocity-/Gate-Eingänge; monophone Pitch-/Velocity-/Gate-/Trigger-Ausgänge; Up, Down, Up/Down und Random; 1–4 Oktaven; interne oder externe Clock; Reset und Gate Length.

### Klangbearbeitung

- **VCA**: linearer oder exponentieller Gain; polyphon.
- **Multimode Filter**: Low-pass, Band-pass und High-pass; Cutoff, Resonanz und Cutoff-CV; stabil bei Selbstoszillation.
- **Four-channel Mixer**: Level, Mute und Pan je Eingang; Stereo-L/R-Ausgänge; explizites Summieren der Voices.
- **Three-band Parametric EQ**: Low, parametrische Mitten und High; Frequency, Gain und Q.
- **Waveshaper**: Drive, Symmetry, Curve und Dry/Wet; intern gegen unbeschränkte Werte geschützt.

### Utilities und Diagnose

- **Attenuverter/Offset**: Skalieren, invertieren und verschieben eines Signals.
- **Voice Split/Merge**: einzelne Voice Channels herausführen oder in ein polyphones Signal bündeln.
- **Feedback Delay**: genau ein Sample Verzögerung zum Aufbau expliziter Feedbackpfade.
- **Scope**: ein oder zwei Signale, Trigger-Modus und gedrosselte Visualisierung ohne DSP-Rückwirkung.

Jeder musikalisch sinnvolle CV-Eingang besitzt einen lokalen Amount-/Attenuverter-Regler. Parameteränderungen werden geglättet; Gate, Trigger, Sync und Clock bleiben flankengetreu.

## 7. Patch- und Bedienmodell

Ein Patch speichert Modul-ID, Modultyp und Version, Position, Parameterwerte, Kabel, UI-Ansicht und optionale Metadaten. Flüchtiger DSP-Zustand wie Oszillatorphase wird nicht gespeichert.

Das JSON-Format erhält ab der ersten Version eine Schema-Version und explizite Migrationen. Autosave schreibt transaktional nach IndexedDB. Import und Export funktionieren ohne Server. Beim Öffnen wird nie stillschweigend überschrieben; beschädigte oder teilweise unbekannte Patches liefern eine verständliche Diagnose.

Die Oberfläche enthält:

- durchsuchbare Modulpalette,
- frei verschieb- und zoombares Rack,
- Drag-and-drop für Module und Kabel,
- visuelle Hervorhebung gültiger Kabelziele,
- Anzeige von Voice-Anzahl, Clipping und CPU-Last,
- Undo/Redo für alle strukturellen Änderungen und Parameter,
- Reset per Doppelklick sowie präzise Werteingabe,
- Tastaturbedienung für fokussierbare Regler,
- Audio-Not-Aus, der immer auf dem Main Thread erreichbar bleibt.

## 8. Performance- und Qualitätsbudgets

Referenzumgebung ist ein aktueller Desktop-Browser bei 48 kHz und Render-Quanten von 128 Samples. Die Abnahme erfolgt mit einem dokumentierten Mittelklasse-Laptop statt nur auf der Entwicklungsmaschine.

- Der p99-DSP-Durchlauf bleibt beim Referenzpatch unter 80 % des Audiozeitbudgets.
- Referenzpatch: 16 Voices, je zwei VCOs, ADSR, Multimode Filter und VCA sowie global LFO, Mixer, EQ, Waveshaper und Audio Output.
- Im steady state gibt es im Audiopfad keine Heap-Allokationen und keine unbeschränkten Schleifen.
- Rack-Interaktion hält bei 100 Modulen und 150 sichtbaren Kabeln 60 fps im üblichen Desktop-Viewport.
- Dragging, Zooming, Autosave und Scope-Rendering verursachen keine Audioaussetzer.
- NaN, Infinity und extreme Rückkopplungswerte werden an Modulgrenzen abgefangen; der Master-Ausgang kann jederzeit stummgeschaltet werden.

Optimierungen werden anhand integrierter DSP-Zeitmessung und reproduzierbarer Benchmarks vorgenommen. SIMD, Shared Memory und WebGL sind Optionen, keine Voraussetzungen des ersten vertikalen Durchstichs.

## 9. Teststrategie

- **DSP-Unit-Tests**: Spannungsnorm, Voice-Broadcast, Gate-/Trigger-Flanken, Hüllkurvenphasen, Filterstabilität und Voice Stealing.
- **Golden Tests**: deterministische kurze Audio-Renderings und Messung charakteristischer Werte statt fragiler Vollvergleich langer Audiodateien.
- **Graph-Tests**: Fan-out, Polyphonie, fehlende Kanäle, atomare Änderungen, Zyklenerkennung und Feedback Delay.
- **Patch-Tests**: JSON-Roundtrip, Migrationen, unbekannte Module und beschädigte Dateien.
- **Browser-Tests**: Audio-Freigabe per User Gesture, Kabelinteraktion, MIDI-Gerätewechsel, Import/Export und Autosave.
- **Performance-Tests**: Referenzpatch im Rust-Benchmark und im echten AudioWorklet; Regressionen werden im CI sichtbar gemacht.
- **Manuelle Audio-QA**: Knackser, Aliasing, Regelgefühl, Resonanz, Feedback und Wechsel von MIDI-Geräten.

## 10. Umsetzungsreihenfolge

### Meilenstein 0 – Toolchain und Audio-Durchstich

SolidJS/Vite, Rust/WASM und AudioWorklet verbinden. Ein fest verdrahteter Oszillator erzeugt über den Audio Output hörbaren Ton. Build, Tests und lokales HTTPS funktionieren reproduzierbar.

### Meilenstein 1 – Patch-Kern

Versioniertes Protokoll, Modulregistry, Graphcompiler, Signalpuffer, Kabelregeln, Parameter-Smoothing und atomare Graphänderungen implementieren. UI kann Module platzieren und VCO → Audio Output verkabeln.

### Meilenstein 2 – Polyphonie und MIDI

16 Voice Channels, Broadcast-Regeln, MIDI-Input, Bildschirmtastatur, ADSR, VCA und Voice Allocation ergänzen. Abnahme: polyphoner MIDI-Patch mit stabilen Gates, Triggern, Velocity und Sustain.

### Meilenstein 3 – Musikalischer Kern

Noise, LFO, Filter, Mixer, Arpeggiator, EQ, Waveshaper, Utilities, Feedback Delay und Scope implementieren. Abnahme: sämtliche Kernmodule lassen sich während laufender Wiedergabe ohne Audioaussetzer patchen.

### Meilenstein 4 – Produktfähiger Patch-Workflow

Autosave, Import/Export, Migrationen, Undo/Redo, Modulsuche, Zoom/Pan, präzise Reglerbedienung, Missing-Module-Platzhalter und Fehleranzeigen fertigstellen.

### Meilenstein 5 – Performance und Release-Härtung

Referenzbenchmarks erfüllen, Speicher- und NaN-Schutz prüfen, Audio-Not-Aus testen, Accessibility-Basis und End-to-End-Flows abschließen. Erst danach wird der MVP veröffentlicht.

### Meilenstein 6 – Granularsynthese

Lokalen Sample-Import und persistente Sample-Assets entwerfen, danach einen polyphonen Granular Synthesizer mit Position, Grain Size, Density, Spray, Pitch, Envelope und Freeze bauen. Dieser Meilenstein beginnt erst, wenn die MVP-Engine ihre Performancebudgets nachweislich hält.

## 11. Definition of Done des MVP

Der MVP ist fertig, wenn alle Core Modules vorhanden sind, der MIDI-Referenzpatch gespeichert und portabel geladen werden kann, alle automatisierten Korrektheits- und Browsertests bestehen, die Performancebudgets auf der Referenzhardware eingehalten werden und ein 30-minütiger manueller Spieltest mit Live-Patching weder Audioaussetzer noch unkontrollierbare Ausgangspegel erzeugt.
