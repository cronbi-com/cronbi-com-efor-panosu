import { createClient } from "@supabase/supabase-js";
import { FormValidationError } from "./errors.ts";
import type { boardResponse } from "../server/calculation.ts";
import type { StoredState } from "../server/state.ts";

export type Board = ReturnType<typeof boardResponse>;
export type Person = Board["people"][number];
export type Bootstrap = Pick<
  StoredState,
  "revision" | "currentMonth" | "periods" | "sourceStatus" | "sourceSyncedAt"
> & { role: "employee" | "admin" };
export type Preview = {
  revision: string;
  command: Record<string, unknown>;
  month: string;
  proposed: { id: string | null };
  configurationAfter: unknown;
  impact: {
    before: {
      memberId: string;
      displayName: string;
      invoice: { totalGrossCents: string };
    }[];
    after: {
      memberId: string;
      displayName: string;
      invoice: { totalGrossCents: string };
    }[];
  } | null;
  impacts?: {
    month: string;
    before: {
      memberId: string;
      displayName: string;
      invoice: { totalGrossCents: string };
    }[];
    after: {
      memberId: string;
      displayName: string;
      invoice: { totalGrossCents: string };
    }[];
  }[];
};
export class ApiError extends Error {
  readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.status = status;
  }
}
const messages: Record<string, string> = {
  close_not_prepared: "Güncel görevlerle kapanış hesabını yeniden hazırlayın.",
  sizing_pending:
    "Boylandırma işleminin sonucu doğrulanmalı. İşlem durumunu kontrol edin.",
  plane_write_disabled: "Panelden Plane boylandırması henüz etkin değil.",
  plane_write_forbidden:
    "Plane hesabının bu görevi düzenleme yetkisi bulunmuyor.",
  plane_task_changed:
    "Görev etiketleri değişti. Güncel görevleri alıp boylandırmayı yeniden inceleyin.",
  plane_write_uncertain:
    "Boylandırmanın sonucu doğrulanamadı. İşlem durumunu kontrol edin; doğrulanmadan kesinleştirme yapılamaz.",
  plane_write_failed:
    "Boylandırma kaydedilemedi. Bağlantıyı ve işlem durumunu kontrol edin.",
  plane_read_failed: "Plane görev bilgisi alınamadı. Yeniden deneyin.",
  plane_invalid_labels:
    "Görevin etiket bilgisi doğrulanamadı. Plane kaydını kontrol edin.",
  size_label_not_found:
    "Projede seçilen S/M/L etiketi bulunamadı veya birden fazla eşleşme var.",
  invalid_task_selection: "Görev seçimi geçersiz. Güncel listeyi kontrol edin.",
  source_not_configured: "Plane bağlantı ayarları henüz tamamlanmadı.",
  source_fetch_failed:
    "Plane aktarımı tamamlanamadı. Son başarılı görev kaydı korundu; görünümü yenileyerek durumu kontrol edin.",
  import_running:
    "Başka bir Plane aktarımı sürüyor. Tamamlandıktan sonra görünümü yenileyin.",
  logout_failed:
    "Çıkış tamamlanamadı. Bağlantınızı kontrol edip yeniden deneyin.",
  invalid_server_response:
    "Sunucunun yanıtı okunamadı. Bağlantınızı kontrol edip yeniden deneyin.",
  invalid_member_selection:
    "Atama için en az bir çalışan seçin (en fazla 200).",
  duplicate_member_selection: "Aynı kişi birden fazla kez seçilemez.",
  invalid_payment_parameters:
    "Hedef sıfırdan büyük, alt tolerans 0–100 arasında olmalı.",
  invalid_credentials: "Kullanıcı adı veya şifre hatalı.",
  login_temporarily_unavailable:
    "Giriş deneme sınırına ulaşıldı. Bir süre sonra tekrar deneyin.",
  unauthorized: "Oturum süresi doldu. Yeniden giriş yapın.",
  forbidden: "Bu işlem için erişiminiz bulunmuyor.",
  stale_revision:
    "Veriler değişti. Girdileriniz korundu; güncel veriyi alıp değişikliği yeniden inceleyin.",
  source_not_ready:
    "Görev kaynağı henüz hazır değil. Son aktarımın tamamlanması gerekiyor.",
  missing_effective_parameters:
    "Bu dönem için ücret veya hesap kuralları henüz tanımlanmamış.",
  not_found: "İstenen kayıt bulunamadı.",
  closed_effective_period: "Kesinleşmiş döneme etki eden ayar değiştirilemez.",
  closed_period: "Bu dönem kesinleşmiş; kayıt değiştirilemez.",
  not_open_period: "Dönem açık değil.",
  invalid_reference:
    "Seçilen kişi veya title artık kullanılamıyor. Güncel listeyi kontrol edin.",
  conflicting_record: "Bu kayıt zaten var. Güncel veriyi alın.",
  invalid_review:
    "İnceleme geçerliliğini yitirmiş. Kapanış kontrolünü yeniden oluşturun.",
  calculation_blocked:
    "Kontrol gerektiren kayıtlar çözülmeden dönem kesinleştirilemez.",
  title_not_effective:
    "Bu title için seçilen ayda geçerli ücret ayarı bulunmuyor.",
  migration_not_ready: "Geçmiş görev aktarımı henüz doğrulanmadı.",
  month_not_ended: "Dönem takvim olarak bitmeden kesinleştirilemez.",
  older_open_period: "Önce daha eski açık dönem kesinleştirilmeli.",
  empty_staff: "Hesaba dahil çalışan bulunmuyor.",
  missing_previous_period: "Önce bir önceki dönemi açın.",
  meeting_not_confirmed: "Toplantı mutabakatı onaylanmalı.",
};
export function errorText(error: unknown): string {
  if (error instanceof FormValidationError) return error.message;
  if (error instanceof ApiError)
    return (
      messages[error.message] ??
      "İşlem tamamlanamadı. Verileri kontrol edip tekrar deneyin."
    );
  if (
    error instanceof Error &&
    ["TimeoutError", "AbortError", "TypeError"].includes(error.name)
  )
    return "Sunucuya ulaşılamadı. Bağlantınızı kontrol edin; kayıt durumunu yenileyerek doğrulayın.";
  return "Alanları kontrol edin. Sayısal değerleri örneğin 1.250,50 veya 1250.50 biçiminde girin.";
}
export function clients() {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as
    | string
    | undefined;
  const api = import.meta.env.VITE_EFOR_API_URL as string | undefined;
  if (!url || !key || !api) throw new Error("missing_public_configuration");
  for (const address of [url, api]) {
    const parsed = new URL(address);
    if (parsed.username || parsed.password || parsed.search || parsed.hash)
      throw new Error("invalid_public_configuration");
    if (
      parsed.protocol !== "https:" &&
      !(
        parsed.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(parsed.hostname)
      )
    )
      throw new Error("invalid_public_configuration");
  }
  const supabase = createClient(url, key, {
    auth: {
      storageKey: "cronbi-efor-session",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  async function request<T>(
    route: string,
    body: unknown = {},
    publicRequest = false,
  ): Promise<T> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (!publicRequest) {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session) throw new ApiError("unauthorized", 401);
      headers.authorization = `Bearer ${data.session.access_token}`;
    }
    const response = await fetch(`${api!.replace(/\/$/, "")}/${route}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(
        route === "size-tasks"
          ? 240000
          : ["refresh-source", "prepare-close"].includes(route)
            ? 120000
            : 20000,
      ),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
    const result = await response.json().catch(() => {
      throw new ApiError("invalid_server_response", 502);
    });
    if (!response.ok)
      throw new ApiError(
        typeof result.error === "string" ? result.error : "request_failed",
        response.status,
      );
    return result as T;
  }
  return { supabase, request };
}
