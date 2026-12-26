# Share the workspace components across Practice and Study

[MUS-130](https://linear.app/music-ai-platform/issue/MUS-130) started from the Studio shell at `4225de5`. The timeline and guide each computed notes for the same passage, and the two volume controls remembered different levels.

Keep the existing player at the import boundary. The [session](../../frontend/src/session/use-song-session.ts) now computes visible notes, keyboard state and selection for the whole workspace. One mute action restores the same gain from either control. Each view keeps independent panel sizes and visibility. The [component contracts](../COMPONENTS.md#frontend-ownership) describe ownership and dependency checks.

Use the same media and viewport for before and after checks. Existing Study and Studio routes remain available during the migration. Test real playback separately from silent component stories.
