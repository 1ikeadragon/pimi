import { View } from "react-native";
import { Budget } from "./budget.js";
import { GenerationCard } from "./generation-card.js";
import { useLab } from "./lab-context.js";
import { useWidth } from "./lab.js";
import { NowStrip } from "./now-strip.js";
import { CandidatesChart, ObjectiveCard } from "./objective-charts.js";
import { ResultCard } from "./result-card.js";

const TWO_COLUMN_MIN_WIDTH = 720;

const FINISHED_CHART_HEIGHT = 320;

/** A finished run leads with a full-width chart and the promoted chain; the header already says how it ended. */
function FinishedOverview(props: { columns: boolean }) {
  const { styles } = useLab();
  return (
    <>
      <ObjectiveCard height={FINISHED_CHART_HEIGHT} />
      <ResultCard />
      <CandidatesChart height={FINISHED_CHART_HEIGHT} />
      {props.columns ? (
        <View style={styles.columns}>
          <View style={styles.column}>
            <GenerationCard />
          </View>
          <View style={styles.column}>
            <Budget />
          </View>
        </View>
      ) : (
        <>
          <GenerationCard />
          <Budget />
        </>
      )}
    </>
  );
}

/** Two columns when the pane is wide enough; one column in the phone order otherwise. */
export function Overview() {
  const { state, styles } = useLab();
  const [width, onLayout] = useWidth();
  const columns = width >= TWO_COLUMN_MIN_WIDTH;
  if (state.status !== "running") {
    return (
      <View style={styles.stack16} onLayout={onLayout}>
        <FinishedOverview columns={columns} />
      </View>
    );
  }
  return (
    <View style={styles.stack16} onLayout={onLayout}>
      <NowStrip />
      {columns ? (
        <View style={styles.columns}>
          <View style={styles.column}>
            <ObjectiveCard />
            <CandidatesChart />
          </View>
          <View style={styles.column}>
            <Budget />
            <GenerationCard />
          </View>
        </View>
      ) : (
        <>
          <Budget />
          <ObjectiveCard />
          <GenerationCard />
          <CandidatesChart />
        </>
      )}
    </View>
  );
}
