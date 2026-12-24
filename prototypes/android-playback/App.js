// PROTOTYPE. One button per test, and the full player state underneath.
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useActiveTrack, usePlayback, usePolledProgress, useQueue, seekBy, togglePlayback, getRate } from 'react-native-audio-browser'
import { run, runs } from './player'
const B = ({ t, f }) => (
  <Pressable onPress={f} style={s => [st.b, (s.pressed || s.focused) && st.on]}><Text style={st.t}>{t}</Text></Pressable>
)
export default function App() {
  const track = useActiveTrack(), playback = usePlayback(), p = usePolledProgress(500), queue = useQueue()
  return (
    <ScrollView style={st.page} contentContainerStyle={st.in}>
      <Text style={st.h}>Soundfold playback prototype</Text>
      <View style={st.row}>{Object.keys(runs).map(r => <B key={r} t={r} f={() => run(r)} />)}</View>
      <View style={st.row}>
        <B t="play / pause" f={togglePlayback} /><B t="-30 s" f={() => seekBy(-30)} /><B t="+30 s" f={() => seekBy(30)} />
      </View>
      <Text style={st.s}>{JSON.stringify({ state: playback.state, error: playback.error, rate: getRate(),
        position: +p.position.toFixed(1), duration: p.duration, track: track?.title, queue: queue.map(q => q.id) }, null, 2)}</Text>
    </ScrollView>
  )
}
const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#111' }, in: { padding: 24, paddingTop: 64, gap: 16 },
  h: { color: '#fff', fontSize: 22 }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  b: { padding: 12, borderRadius: 8, backgroundColor: '#333' }, on: { backgroundColor: '#2a6' },
  t: { color: '#fff', fontSize: 16 }, s: { color: '#9f9', fontFamily: 'monospace', fontSize: 13 }
})
