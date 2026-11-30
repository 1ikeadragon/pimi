import { View } from "react-native";
import { Budget } from "./budget.js";
import { GenerationCard } from "./generation-card.js";
import { useLab } from "./lab-context.js";
import { useWidth } from "./lab.js";
import { NowStrip } from "./now-strip.js";
import { CandidatesChart, ObjectiveCard } from "./objective-charts.js";

const TWO_COLUMN_MIN_WIDTH = 720;

/** Two columns when the pane is wide enough; one column in the phone order otherwise. */
export function Overview() {
  const { styles } = useLab();
  const [width, onLayout] = useWidth();
  const columns = width >= TWO_COLUMN_MIN_WIDTH;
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
