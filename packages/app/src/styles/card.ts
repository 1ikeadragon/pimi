import { StyleSheet } from "react-native-unistyles";

/**
 * The card chrome of the annotation editor, for cards that sit in the chat timeline: a raised
 * surface with a hairline border, an `xl` radius and tight padding and gaps. No shadow: the timeline
 * carries none.
 * Text inside sits on the card's inner rail with `paddingHorizontal: spacing[1]`.
 */
export const cardStyles = StyleSheet.create((theme) => ({
  surface: {
    backgroundColor: theme.colors.surfaceRaised,
    borderWidth: theme.skin.border.frame,
    borderColor: theme.colors.border,
    borderRadius: theme.skin.radius.card,
    padding: theme.spacing[2],
    gap: theme.spacing[1],
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[1],
  },
  title: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  text: {
    paddingHorizontal: theme.spacing[1],
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  footer: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: theme.spacing[1],
  },
}));
