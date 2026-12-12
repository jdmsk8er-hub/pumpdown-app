import { createClient } from "@supabase/supabase-js";

// The publishable key is designed to be public. Never put the secret/service_role key here.
const url = import.meta.env.VITE_SUPABASE_URL || "https://lxahghuodkjcatgjblvj.supabase.co";
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || "sb_publishable_IiHTb64Oe5z5ptY7HekWmA_WYRxbDqt";

export const supabase = createClient(url, key);
