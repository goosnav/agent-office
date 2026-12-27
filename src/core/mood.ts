import { MoodSchema } from './types'

// Only the explicit field on an already verified structured response is evidence.
// A missing or unrecognized value never changes acceptance or triggers a retry.
export function reportedMood(response?: string) {
  if (!response) return
  try {
    const field = MoodSchema.safeParse(JSON.parse(response)?.mood)
    if (field.success) return field.data
  } catch {
    // Free text and legacy records have no structured check-in.
  }
}
export const moodField = { type: 'string', enum: [...MoodSchema.options, 'unknown'] }
export const checkIn =
  'Describe doing this task separately from its outcome. Mood: happy, steady, frustrated, stuck or unknown.'
