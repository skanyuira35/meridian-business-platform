-- Ensure PostgREST discovers the newly-created business inventory read model.
notify pgrst, 'reload schema';
