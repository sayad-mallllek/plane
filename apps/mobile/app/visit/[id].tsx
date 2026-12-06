import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import React, { useCallback, useRef, useState } from "react";
import { Alert, Pressable, RefreshControl, View } from "react-native";

import { Entity, endpoints, EntityContact, TechnicalVisit } from "@/api";
import { useAuth } from "@/auth/AuthContext";
import { Button, Card, ContactSheet, Divider, Loading, RichTextViewer, Row, Screen, Text } from "@/components";
import { useAsync } from "@/hooks/useAsync";
import { useEntityContacts } from "@/hooks/useEntityContacts";
import { useSync } from "@/offline/SyncProvider";
import { usePermissions } from "@/permissions/usePermissions";
import { useTheme } from "@/theme";
import { shortDate } from "@/utils/format";
import { contactIdsOf, contactSubtitle, parseContacts } from "@/utils/visit-contacts";

const MOTIVATIONS: { key: keyof TechnicalVisit; label: string }[] = [
  { key: "mot_update", label: "Update" },
  { key: "mot_bug_fix", label: "Bug fix" },
  { key: "mot_training", label: "Training" },
  { key: "mot_improvement", label: "Improvement" },
  { key: "mot_commercial", label: "Commercial" },
  { key: "mot_other", label: "Other" },
];

// Completed (4) and Canceled (5) are closed for editing, same as the web.
const CLOSED_STATUS = [4, 5];

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <Row align="space-between" style={{ paddingVertical: 6 }}>
      <Text variant="secondary">{label}</Text>
      <Text weight="medium">{value || "—"}</Text>
    </Row>
  );
}

export default function VisitDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { activeWorkspace } = useAuth();
  const slug = activeWorkspace?.slug;
  const router = useRouter();
  const { can } = usePermissions();
  const { online } = useSync();
  const { colors, radius, spacing } = useTheme();

  const visit = useAsync<TechnicalVisit | null>(() => (slug && id ? endpoints.visits.get(slug, id) : Promise.resolve(null)), [slug, id]);
  const entities = useAsync<Entity[]>(() => (slug ? endpoints.entities.list(slug) : Promise.resolve([])), [slug]);
  // Only fetches after the visit is known: before that the entity is unknown and
  // the list would come with the contacts of the whole workspace.
  const directory = useEntityContacts(visit.data ? slug : undefined, visit.data?.entity_id);

  const [picker, setPicker] = useState(false);
  const [linking, setLinking] = useState(false);

  // The contact record is edited on another route; when coming back from it this screen
  // does not remount, so without reloading on focus the list would stay outdated.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      visit.refetch();
    }, [visit.refetch]),
  );

  if (visit.loading && !visit.data) return <Loading />;
  const v = visit.data;
  if (!v) return <Screen><Text>Visit not found.</Text></Screen>;
  const entity = entities.data?.find((e) => e.id === v.entity_id);
  const tags = MOTIVATIONS.filter((m) => Boolean(v[m.key]));
  const contacts = v.contact_records ?? [];
  const linkedIds = contactIdsOf(v);
  const legacyContacts = parseContacts(v.contacts);
  const canEditContacts = can("manageVisits") && !CLOSED_STATUS.includes(v.status ?? 0);

  // Linking requires the id that only the server issues, so it does not go through the outbox
  // (which queues only creations): without a connection the section is read-only.
  const setContactIds = async (ids: string[]) => {
    if (!slug || !id) return;
    setLinking(true);
    try {
      await endpoints.visits.update(slug, id, { contact_ids: ids });
      visit.refetch();
    } catch {
      Alert.alert("Error", "Could not update the contacts of this visit.");
    } finally {
      setLinking(false);
    }
  };

  const toggleContact = (contact: EntityContact) =>
    setContactIds(
      linkedIds.includes(contact.id) ? linkedIds.filter((c) => c !== contact.id) : [...linkedIds, contact.id],
    );

  const openEditor = (contactId: string) => router.push(`/visit/contact?id=${v.id}&contact_id=${contactId}`);

  return (
    <Screen scroll refreshControl={<RefreshControl refreshing={visit.loading} onRefresh={visit.refetch} tintColor={colors.primary} />}>
      <Text variant="title">{v.visit_number ? `Visit #${v.visit_number}` : "Technical visit"}</Text>

      <Card>
        <Field label="Entity" value={entity?.name} />
        <Divider />
        <Field label="Municipality" value={v.city} />
        <Divider />
        <Field label="Period" value={v.period} />
        <Divider />
        <Field label="Scheduled" value={shortDate(v.scheduled_date)} />
        <Divider />
        <Field label="Performed" value={shortDate(v.started_at)} />
      </Card>

      {tags.length ? (
        <Row gap={6} style={{ flexWrap: "wrap" }}>
          {tags.map((t) => (
            <View key={String(t.key)} style={{ backgroundColor: colors.primaryMuted, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
              <Text variant="caption" color={colors.primary}>{t.label}</Text>
            </View>
          ))}
        </Row>
      ) : null}

      <Row align="space-between">
        <Text variant="heading">Contacts</Text>
        {canEditContacts && online && contacts.length ? (
          <Button title="Add" variant="ghost" onPress={() => setPicker(true)} />
        ) : null}
      </Row>
      <Card>
        {contacts.length ? (
          contacts.map((c, i) => (
            <React.Fragment key={c.id}>
              {i ? <Divider /> : null}
              <Pressable disabled={!canEditContacts || !online} onPress={() => openEditor(c.id)} style={{ paddingVertical: 8 }}>
                <Row align="space-between">
                  <View style={{ flex: 1 }}>
                    <Text weight="medium">{c.name}</Text>
                    {contactSubtitle(c) ? <Text variant="tertiary">{contactSubtitle(c)}</Text> : null}
                  </View>
                  {canEditContacts && online ? <ChevronRight size={16} color={colors.textTertiary} /> : null}
                </Row>
              </Pressable>
            </React.Fragment>
          ))
        ) : (
          <>
            <Text variant="secondary">No contact registered for this visit.</Text>
            {canEditContacts && online ? (
              <Button title="Add contact" variant="secondary" onPress={() => setPicker(true)} />
            ) : null}
          </>
        )}

        {legacyContacts.length ? (
          <>
            <Divider />
            <Text variant="caption">Noted in the service desk (history, read-only)</Text>
            {legacyContacts.map((name, i) => (
              <Text key={`${i}-${name}`} variant="secondary">• {name}</Text>
            ))}
          </>
        ) : null}

        {canEditContacts && !online ? (
          <View style={{ backgroundColor: colors.pendingBg, borderRadius: radius.sm, padding: spacing.sm }}>
            <Text variant="tertiary" color={colors.pending}>
              Offline — a connection is needed to change the contacts of this visit.
            </Text>
          </View>
        ) : null}
      </Card>

      <Text variant="heading">Summary</Text>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <RichTextViewer html={v.summary ?? ""} minHeight={100} />
      </Card>

      <Text variant="heading">Conclusion</Text>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <RichTextViewer html={v.conclusion ?? ""} minHeight={100} />
      </Card>

      <ContactSheet
        visible={picker}
        contacts={directory.contacts}
        types={directory.types}
        defaultTypeId={directory.defaultTypeId}
        selectedIds={linkedIds}
        loading={directory.loading}
        busy={linking}
        canCreate={can("createIntake")}
        emptyHint={
          v.entity_id
            ? "No contact registered for this entity — register who received the team."
            : "This visit has no entity; the list shows the workspace contacts."
        }
        onToggle={toggleContact}
        onCreate={async (draft) => {
          const created = await directory.create(draft);
          await setContactIds([...linkedIds, created.id]);
        }}
        onClose={() => setPicker(false)}
      />
    </Screen>
  );
}
