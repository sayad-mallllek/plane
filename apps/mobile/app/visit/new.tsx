import { useRouter } from "expo-router";
import { Check } from "lucide-react-native";
import React, { useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { Entity, endpoints, TechnicalVisit } from "@/api";
import { useAuth } from "@/auth/AuthContext";
import { Button, Card, ContactSheet, Input, RichTextEditor, Row, Screen, Text } from "@/components";
import { OptionSheet } from "@/components/Sheet";
import { useAsync } from "@/hooks/useAsync";
import { useEntityContacts } from "@/hooks/useEntityContacts";
import { useSync } from "@/offline/SyncProvider";
import { usePermissions } from "@/permissions/usePermissions";
import { useTheme } from "@/theme";

const MOTIVATIONS: { key: string; label: string }[] = [
  { key: "mot_update", label: "Update" },
  { key: "mot_bug_fix", label: "Bug fix" },
  { key: "mot_training", label: "Follow-up/Training" },
  { key: "mot_improvement", label: "Improvement request" },
  { key: "mot_commercial", label: "Commercial" },
  { key: "mot_other", label: "Other" },
];

export default function NewVisitScreen() {
  const { activeWorkspace, me } = useAuth();
  const slug = activeWorkspace?.slug;
  const router = useRouter();
  const { online, enqueue } = useSync();
  const { can } = usePermissions();
  const { colors, radius, spacing } = useTheme();

  const entities = useAsync<Entity[]>(() => (slug ? endpoints.entities.list(slug) : Promise.resolve([])), [slug]);

  const [entityId, setEntityId] = useState<string | undefined>();
  const [contactIds, setContactIds] = useState<string[]>([]);
  const [city, setCity] = useState("");
  const [scheduledDate, setScheduledDate] = useState("");
  const [period, setPeriod] = useState("");
  const [summary, setSummary] = useState("");
  const [conclusion, setConclusion] = useState("");
  const [mot, setMot] = useState<Record<string, boolean>>({});
  const [motOther, setMotOther] = useState("");
  const [entitySheet, setEntitySheet] = useState(false);
  const [contactSheet, setContactSheet] = useState(false);
  const [saving, setSaving] = useState(false);

  // The list is the chosen entity's; without an entity there is nothing to load.
  const directory = useEntityContacts(entityId ? slug : undefined, entityId);

  const toggle = (k: string) => setMot((m) => ({ ...m, [k]: !m[k] }));

  const toggleContact = (contactId: string) =>
    setContactIds((ids) => (ids.includes(contactId) ? ids.filter((c) => c !== contactId) : [...ids, contactId]));

  // Changing the entity invalidates the choice: the contacts belong to another agency.
  const selectEntity = (value: string) => {
    setEntityId(value);
    setContactIds([]);
  };

  const openContacts = () => {
    if (!entityId) {
      Alert.alert("Entity required", "Choose the entity before entering the contacts.");
      return;
    }
    if (!online) {
      Alert.alert(
        "No connection",
        "The contacts come from the entity record. Save the visit now and link them when the connection returns.",
      );
      return;
    }
    setContactSheet(true);
  };

  const submit = async () => {
    if (!slug) return;
    const body: Partial<TechnicalVisit> = {
      entity_id: entityId,
      technician_id: me?.id,
      contact_ids: contactIds,
      city: city.trim() || null,
      scheduled_date: scheduledDate.trim() || null,
      period: period.trim() || null,
      summary,
      conclusion,
      mot_update: !!mot.mot_update,
      mot_bug_fix: !!mot.mot_bug_fix,
      mot_training: !!mot.mot_training,
      mot_improvement: !!mot.mot_improvement,
      mot_commercial: !!mot.mot_commercial,
      mot_other: !!mot.mot_other,
      mot_other_description: motOther.trim() || null,
    };
    setSaving(true);
    try {
      if (online) await endpoints.visits.create(slug, body);
      else await enqueue({ kind: "visit", slug, label: city || "Visit", body: body as Record<string, unknown> });
      router.back();
    } catch {
      await enqueue({ kind: "visit", slug, label: city || "Visit", body: body as Record<string, unknown> });
      Alert.alert("Saved offline", "The visit will be synced when the connection returns.");
      router.back();
    } finally {
      setSaving(false);
    }
  };

  const selectedEntity = entities.data?.find((e) => e.id === entityId);
  const selectedContacts = directory.contacts.filter((c) => contactIds.includes(c.id));

  return (
    <Screen scroll>
      <Pressable onPress={() => setEntitySheet(true)} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: spacing.md }}>
        <Text variant="caption">Entity</Text>
        <Text weight="medium">{selectedEntity?.name ?? "Select"}</Text>
      </Pressable>

      <View style={{ gap: spacing.xs }}>
        <Text variant="caption">Contacts (who received)</Text>
        <Pressable onPress={openContacts} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md }}>
          <Text weight="medium">{selectedContacts.length ? selectedContacts.map((c) => c.name).join(", ") : "Select contacts"}</Text>
        </Pressable>
        {!entityId ? <Text variant="tertiary">Choose the entity to list its contacts.</Text> : null}
        {!online ? <Text variant="tertiary" color={colors.pending}>Offline — contacts need a connection; the visit can still be saved.</Text> : null}
      </View>

      <Row gap={spacing.md}>
        <View style={{ flex: 1, gap: spacing.xs }}>
          <Text variant="caption">Municipality</Text>
          <Input value={city} onChangeText={setCity} placeholder="City" />
        </View>
        <View style={{ flex: 1, gap: spacing.xs }}>
          <Text variant="caption">Period</Text>
          <Input value={period} onChangeText={setPeriod} placeholder="Morning/Afternoon" />
        </View>
      </Row>

      <View style={{ gap: spacing.xs }}>
        <Text variant="caption">Scheduled date (YYYY-MM-DD)</Text>
        <Input value={scheduledDate} onChangeText={setScheduledDate} placeholder="2026-06-15" autoCapitalize="none" />
      </View>

      <Text variant="heading">Reasons</Text>
      <Card>
        {MOTIVATIONS.map((m) => (
          <Pressable key={m.key} onPress={() => toggle(m.key)} style={{ paddingVertical: spacing.sm }}>
            <Row gap={spacing.sm}>
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  borderWidth: 2,
                  borderColor: mot[m.key] ? colors.primary : colors.border,
                  backgroundColor: mot[m.key] ? colors.primary : "transparent",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {mot[m.key] ? <Check size={16} color={colors.onPrimary} /> : null}
              </View>
              <Text>{m.label}</Text>
            </Row>
          </Pressable>
        ))}
        {mot.mot_other ? <Input value={motOther} onChangeText={setMotOther} placeholder="Describe other reasons" /> : null}
      </Card>

      <Text variant="heading">Summary</Text>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <RichTextEditor value={summary} onChange={setSummary} placeholder="Visit summary…" minHeight={160} />
      </Card>

      <Text variant="heading">Conclusion</Text>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <RichTextEditor value={conclusion} onChange={setConclusion} placeholder="Conclusion / next steps…" minHeight={160} />
      </Card>

      {!online ? <Text variant="tertiary" color={colors.pending}>Offline — will be synced later.</Text> : null}
      <Button title="Save visit" onPress={submit} loading={saving} />

      <OptionSheet
        visible={entitySheet}
        title="Entity"
        selected={entityId}
        onSelect={(v) => selectEntity(String(v))}
        onClose={() => setEntitySheet(false)}
        options={(entities.data ?? []).map((e) => ({ value: e.id, label: e.name, description: [e.city, e.state].filter(Boolean).join(" / ") }))}
      />

      <ContactSheet
        visible={contactSheet}
        contacts={directory.contacts}
        types={directory.types}
        defaultTypeId={directory.defaultTypeId}
        selectedIds={contactIds}
        loading={directory.loading}
        canCreate={online && can("createIntake")}
        emptyHint="No contact registered for this entity — register who received the team."
        onToggle={(contact) => toggleContact(contact.id)}
        onCreate={async (draft) => {
          const created = await directory.create(draft);
          toggleContact(created.id);
        }}
        onClose={() => setContactSheet(false)}
      />
    </Screen>
  );
}
