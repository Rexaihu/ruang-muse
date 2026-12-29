package id.ruangmuse.hub;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Pure schema validation for Ruang Muse backup files.
 * Enforces strict bounds on account count, field lengths, safe avatar filenames,
 * WebP payloads, bidi/Cf rejection, email validation, and guarantees Auto Approve
 * and imported rules are always disabled on import.
 */
final class BackupPolicy {
    static final String FORMAT = "ruang-muse-backup";
    static final int VERSION = 1;
    static final int MAX_BACKUP_BYTES = 5 * 1024 * 1024;
    static final int MAX_ACCOUNTS = 50;
    static final int MAX_SKILLS = 100;
    static final int MAX_WATCHED = 4;
    static final int MAX_DISPLAY_NAME = 32;
    static final int MAX_ACCOUNT_NAME = 32;
    static final int MAX_ACCOUNT_EMAIL = 90;
    static final int MAX_SKILL_NAME = 50;
    static final int MAX_SKILL_TEXT = 35_000;
    static final int MAX_AVATAR_BYTES = 128 * 1024;
    static final int MAX_REVISION = 100_000;
    static final Set<String> ALLOWED_RULES = Set.of("time", "weather", "math");
    static final List<String> ORDERED_RULES = List.of("time", "weather", "math");
    static final Set<String> ALLOWED_AVATAR_COLORS = Set.of(
        "", "violet", "indigo", "plum", "slate", "teal", "rose"
    );

    private static final Pattern SAFE_AVATAR = Pattern.compile(
        "^avatar-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.webp$"
    );
    private static final Pattern EMAIL_LOCAL = Pattern.compile("^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$");
    private static final Pattern EMAIL_LABEL = Pattern.compile("^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$");
    private static final Pattern EMAIL_TLD = Pattern.compile("^[A-Za-z]{2,63}$");

    static final class ValidationException extends Exception {
        ValidationException(String message) {
            super(message);
        }
    }

    static final class ExportWarnings {
        final int droppedAccounts;
        final int droppedSkills;
        final int droppedWatched;
        final int truncatedFields;
        final int failedAvatars;

        ExportWarnings(int droppedAccounts, int droppedSkills, int droppedWatched,
                       int truncatedFields, int failedAvatars) {
            this.droppedAccounts = Math.max(0, droppedAccounts);
            this.droppedSkills = Math.max(0, droppedSkills);
            this.droppedWatched = Math.max(0, droppedWatched);
            this.truncatedFields = Math.max(0, truncatedFields);
            this.failedAvatars = Math.max(0, failedAvatars);
        }

        boolean hasAny() {
            return droppedAccounts > 0 || droppedSkills > 0 || droppedWatched > 0
                || truncatedFields > 0 || failedAvatars > 0;
        }

        String summaryNote() {
            if (!hasAny()) return "";
            List<String> parts = new ArrayList<>();
            if (droppedAccounts > 0) parts.add(droppedAccounts + " accounts not included (>50)");
            if (droppedSkills > 0) parts.add(droppedSkills + " Skills not included (>100)");
            if (droppedWatched > 0) parts.add(droppedWatched + " watch-list entries not included (>4)");
            if (truncatedFields > 0) parts.add(truncatedFields + " text fields truncated to fit the limit");
            if (failedAvatars > 0) parts.add(failedAvatars + " local avatars failed to load");
            return " Note: " + String.join(", ", parts) + ".";
        }
    }

    static final class SettingsData {
        final String name;
        final boolean dark;
        final String view;
        final int panels;
        final boolean notifyDone;
        final boolean snippets;
        final boolean autoApprove; // Always forced false
        final Map<String, Boolean> rules;

        SettingsData(String name, boolean dark, String view, int panels,
                     boolean notifyDone, boolean snippets, Map<String, Boolean> rules) {
            this.name = name;
            this.dark = dark;
            this.view = view;
            this.panels = panels;
            this.notifyDone = notifyDone;
            this.snippets = snippets;
            this.autoApprove = false;
            this.rules = rules;
        }
    }

    static final class AccountData {
        final int id;
        final String name;
        final String email;
        final int pic;
        final String photo;
        final String backupId; // Portable metadata only, never a WebView profile key.
        final String avatarColor;

        AccountData(int id, String name, String email, int pic, String photo) {
            this(id, name, email, pic, photo, "", "");
        }

        AccountData(int id, String name, String email, int pic, String photo, String backupId) {
            this(id, name, email, pic, photo, backupId, "");
        }

        AccountData(int id, String name, String email, int pic, String photo,
                    String backupId, String avatarColor) {
            this.backupId = backupId == null ? "" : backupId;
            this.id = id;
            this.name = name;
            this.email = email;
            this.pic = pic;
            this.photo = photo;
            this.avatarColor = avatarColor == null ? "" : avatarColor;
        }
    }

    static final class SkillData {
        final String name;
        final String text;
        final int from;
        final List<Integer> links;
        final int revision;

        SkillData(String name, String text, int from, List<Integer> links, int revision) {
            this.name = name;
            this.text = text;
            this.from = from;
            this.links = links;
            this.revision = revision;
        }
    }

    static final class BackupPayload {
        final SettingsData settings;
        final List<AccountData> accounts;
        final List<Integer> watched;
        final List<SkillData> skills;
        final Map<String, byte[]> avatars;

        BackupPayload(SettingsData settings, List<AccountData> accounts,
                      List<Integer> watched, List<SkillData> skills,
                      Map<String, byte[]> avatars) {
            this.settings = settings;
            this.accounts = accounts;
            this.watched = watched;
            this.skills = skills;
            this.avatars = avatars;
        }
    }

    private BackupPolicy() {}

    static boolean isSafeAvatarFilename(String name) {
        return name != null && SAFE_AVATAR.matcher(name).matches();
    }

    static boolean isValidAvatarColor(String color) {
        return color != null && ALLOWED_AVATAR_COLORS.contains(color);
    }

    static boolean isValidWebp(byte[] data) {
        if (data == null || data.length < 12 || data.length > MAX_AVATAR_BYTES) return false;
        return data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F'
            && data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P';
    }

    static boolean hasControlChars(String s) {
        if (s == null) return false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7f) return true;
        }
        return false;
    }

    static boolean hasBidiOrFormatChars(String s) {
        if (s == null) return false;
        for (int i = 0; i < s.length(); ) {
            int cp = s.codePointAt(i);
            if (Character.getType(cp) == Character.FORMAT
                || (cp >= 0x200B && cp <= 0x200F)
                || (cp >= 0x202A && cp <= 0x202E)
                || (cp >= 0x2060 && cp <= 0x206F)
                || cp == 0xFEFF
                || cp == 0x061C
                || cp == 0x00AD) {
                return true;
            }
            i += Character.charCount(cp);
        }
        return false;
    }

    static boolean hasForbiddenNameChars(String s) {
        return hasControlChars(s) || hasBidiOrFormatChars(s);
    }

    static boolean isValidEmail(String email) {
        if (email == null || email.isEmpty() || email.length() > MAX_ACCOUNT_EMAIL) return false;
        if (hasForbiddenNameChars(email)) return false;
        int at = email.indexOf('@');
        if (at <= 0 || at != email.lastIndexOf('@') || at >= email.length() - 3) return false;
        String local = email.substring(0, at);
        String domain = email.substring(at + 1);
        if (local.startsWith(".") || local.endsWith(".") || local.contains("..")) return false;
        if (!EMAIL_LOCAL.matcher(local).matches()) return false;
        String[] labels = domain.split("\\.", -1);
        if (labels.length < 2) return false;
        for (String label : labels) {
            if (!EMAIL_LABEL.matcher(label).matches()) return false;
        }
        return EMAIL_TLD.matcher(labels[labels.length - 1]).matches();
    }

    static boolean hasNul(String s) {
        return s != null && s.indexOf('\0') >= 0;
    }

    static void validateEnvelopeHeader(String format, int version) throws ValidationException {
        if (!FORMAT.equals(format)) {
            throw new ValidationException("Unrecognized backup file format.");
        }
        if (version != VERSION) {
            throw new ValidationException("Backup file version (" + version + ") is not supported.");
        }
    }

    /**
     * Validates a backup payload for import (always resets all Auto Approve rules to false).
     */
    static BackupPayload validate(BackupPayload raw) throws ValidationException {
        return validateForExport(raw);
    }

    // Legacy rules are accepted for compatibility but can never be re-enabled.
    static BackupPayload validateForExport(BackupPayload raw) throws ValidationException {
        if (raw == null) throw new ValidationException("Backup contents are empty.");
        if (raw.accounts == null) throw new ValidationException("Invalid account list in backup.");
        if (raw.accounts.size() > MAX_ACCOUNTS) {
            throw new ValidationException("Number of accounts exceeds the maximum limit (" + MAX_ACCOUNTS + ").");
        }

        List<AccountData> accounts = new ArrayList<>(raw.accounts.size());
        Set<Integer> accountIds = new HashSet<>();
        Set<String> emails = new HashSet<>();
        Set<String> backupIds = new HashSet<>();
        Set<String> referencedPhotos = new HashSet<>();

        for (int i = 0; i < raw.accounts.size(); i++) {
            AccountData a = raw.accounts.get(i);
            if (a == null) throw new ValidationException("Account entry #" + (i + 1) + " is invalid.");
            if (a.id <= 0 || a.id > 1_000_000) {
                throw new ValidationException("Account ID #" + (i + 1) + " is invalid.");
            }
            if (!accountIds.add(a.id)) {
                throw new ValidationException("Duplicate account ID found in backup.");
            }
            if (a.name == null || hasForbiddenNameChars(a.name)) {
                throw new ValidationException("Account name #" + (i + 1) + " contains invalid characters.");
            }
            String trimmedName = a.name.trim();
            if (trimmedName.isEmpty() || trimmedName.length() > MAX_ACCOUNT_NAME) {
                throw new ValidationException("Account name length must be 1-" + MAX_ACCOUNT_NAME + " characters.");
            }
            String email = a.email == null ? "" : a.email.trim();
            if (!email.isEmpty() && !isValidEmail(email)) {
                throw new ValidationException("Email format for account #" + (i + 1) + " is invalid.");
            }
            if (!email.isEmpty() && !emails.add(email.toLowerCase(Locale.ROOT))) {
                throw new ValidationException("Duplicate account email found in backup.");
            }
            if (a.pic < 1 || a.pic > 6) {
                throw new ValidationException("Default avatar choice for account #" + (i + 1) + " is invalid.");
            }
            String photo = a.photo == null ? "" : a.photo;
            if (!photo.isEmpty()) {
                if (!isSafeAvatarFilename(photo)) {
                    throw new ValidationException("Unsafe avatar file name rejected.");
                }
                referencedPhotos.add(photo);
            }
            if (!a.backupId.isEmpty() &&
                (!a.backupId.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
                    || !backupIds.add(a.backupId))) {
                throw new ValidationException("Invalid or duplicate backup profile ID.");
            }
            String avatarColor = a.avatarColor == null ? "" : a.avatarColor;
            if (!isValidAvatarColor(avatarColor)) {
                throw new ValidationException("Avatar color choice for account #" + (i + 1) + " is invalid.");
            }
            accounts.add(new AccountData(a.id, trimmedName, email, a.pic, photo, a.backupId, avatarColor));
        }

        List<Integer> watched = new ArrayList<>();
        if (raw.watched != null) {
            if (raw.watched.size() > MAX_WATCHED) {
                throw new ValidationException("Watch list exceeds the maximum limit (" + MAX_WATCHED + ").");
            }
            Set<Integer> seenWatched = new HashSet<>();
            for (Integer id : raw.watched) {
                if (id == null || !accountIds.contains(id)) {
                    throw new ValidationException("Watch list refers to a non-existent account.");
                }
                if (seenWatched.add(id)) watched.add(id);
            }
        }

        List<SkillData> skills = new ArrayList<>();
        if (raw.skills != null) {
            if (raw.skills.size() > MAX_SKILLS) {
                throw new ValidationException("Number of Skills exceeds the maximum limit (" + MAX_SKILLS + ").");
            }
            for (int i = 0; i < raw.skills.size(); i++) {
                SkillData s = raw.skills.get(i);
                if (s == null) throw new ValidationException("Skill entry #" + (i + 1) + " is invalid.");
                if (s.name == null || hasForbiddenNameChars(s.name)) {
                    throw new ValidationException("Skill name #" + (i + 1) + " contains invalid characters.");
                }
                String sName = s.name.trim();
                if (sName.isEmpty() || sName.length() > MAX_SKILL_NAME) {
                    throw new ValidationException("Skill name length must be 1-" + MAX_SKILL_NAME + " characters.");
                }
                if (s.text == null || hasNul(s.text)) {
                    throw new ValidationException("Skill content #" + (i + 1) + " is invalid.");
                }
                String sText = s.text;
                if (sText.trim().isEmpty() || sText.length() > MAX_SKILL_TEXT) {
                    throw new ValidationException("Skill content length must be 1-" + MAX_SKILL_TEXT + " characters.");
                }
                if (s.from != 0 && !accountIds.contains(s.from)) {
                    throw new ValidationException("Skill source #" + (i + 1) + " refers to a non-existent account.");
                }
                if (s.revision < 1 || s.revision > MAX_REVISION) {
                    throw new ValidationException("Skill revision number #" + (i + 1) + " is invalid.");
                }
                List<Integer> links = new ArrayList<>();
                if (s.links != null) {
                    if (s.links.size() > MAX_ACCOUNTS) {
                        throw new ValidationException("Skill links exceed the account limit.");
                    }
                    Set<Integer> seenLinks = new HashSet<>();
                    for (Integer lid : s.links) {
                        if (lid == null || !accountIds.contains(lid)) {
                            throw new ValidationException("Skill link refers to a non-existent account.");
                        }
                        if (lid != s.from && seenLinks.add(lid)) links.add(lid);
                    }
                }
                skills.add(new SkillData(sName, sText, s.from, Collections.unmodifiableList(links), s.revision));
            }
        }

        SettingsData rawSet = raw.settings;
        if (rawSet == null) throw new ValidationException("Backup settings section is missing.");
        String displayName = rawSet.name == null ? "" : rawSet.name.trim();
        if (displayName.length() > MAX_DISPLAY_NAME || hasForbiddenNameChars(displayName)) {
            throw new ValidationException("Invalid display name in settings.");
        }
        if (!"grid".equals(rawSet.view) && !"list".equals(rawSet.view)) {
            throw new ValidationException("Invalid view mode in settings.");
        }
        if (rawSet.panels != 2 && rawSet.panels != 4) {
            throw new ValidationException("Number of monitor panels must be 2 or 4.");
        }
        Map<String, Boolean> cleanRules = new LinkedHashMap<>();
        if (rawSet.rules != null) {
            if (rawSet.rules.size() > ALLOWED_RULES.size()) {
                throw new ValidationException("Number of Auto Approve rules exceeds the limit.");
            }
            for (Map.Entry<String, Boolean> e : rawSet.rules.entrySet()) {
                if (!ALLOWED_RULES.contains(e.getKey()) || e.getValue() == null) {
                    throw new ValidationException("Unrecognized Auto Approve rule in backup.");
                }
            }
        }
        for (String k : ORDERED_RULES) cleanRules.put(k, false);
        SettingsData settings = new SettingsData(
            displayName, rawSet.dark, rawSet.view, rawSet.panels,
            rawSet.notifyDone, rawSet.snippets, Collections.unmodifiableMap(cleanRules)
        );

        Map<String, byte[]> avatars = new LinkedHashMap<>();
        if (raw.avatars != null) {
            if (raw.avatars.size() > MAX_ACCOUNTS) {
                throw new ValidationException("Number of avatar attachments exceeds the limit.");
            }
            for (Map.Entry<String, byte[]> e : raw.avatars.entrySet()) {
                String fname = e.getKey();
                if (!isSafeAvatarFilename(fname)) {
                    throw new ValidationException("Unsafe avatar attachment file name rejected.");
                }
                if (!referencedPhotos.contains(fname)) {
                    throw new ValidationException("Avatar attachment is not referenced by any account.");
                }
                byte[] bytes = e.getValue();
                if (!isValidWebp(bytes)) {
                    throw new ValidationException("Avatar image data is not a valid WebP or is too large.");
                }
                avatars.put(fname, bytes);
            }
        }

        return new BackupPayload(
            settings,
            Collections.unmodifiableList(accounts),
            Collections.unmodifiableList(watched),
            Collections.unmodifiableList(skills),
            Collections.unmodifiableMap(avatars)
        );
    }
}
