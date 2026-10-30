export const receiptCopy = {
  en: {
    title: "Receipt to cost",
    competing:
      "Another action already linked this receipt. The existing cost was kept; your unsaved values are available below.",
    unsaved: "Your unsaved values",
    from: "From receipt",
    read: "Read receipt",
    owners: "Owners only",
    linked: "Cost recorded",
    viewCost: "View cost",
    viewReceipt: "View receipt",
    deleted: "Receipt deleted",
    voided: "Linked to voided cost",
    choose: "Choose project document",
    upload: "Upload receipt",
    photo: "Take photo",
    more: "Load more",
    cancel: "Close",
    retry: "Retry",
    save: "Save cost",
    manual: "Enter manually",
    analyze: "Analyze receipt",
    review: "Review proposal",
    loading: "Loading…",
    running:
      "Reading receipt… You can close this window and reopen the result later.",
    privacy:
      "This receipt is visible only to company owners. One receipt can be linked to one cost, including after voiding.",
    restrict:
      "This document is currently shared with members. Restrict it to owners to continue. Previous downloads cannot be recalled; previously issued links may work until expiry.",
    restrictAction: "Restrict to owners and continue",
    disclosure:
      "Analysis sends this document to the configured AI provider. Review every field. Each new attempt uses your allowance, including failed attempts. Extracted content is kept for 30 days; saved costs and original files remain until handled separately.",
    disabled:
      "AI is unavailable or disabled for this company. You can enter the cost manually.",
    remaining: "Analyses remaining",
    failed:
      "The operation failed. Your input is preserved. Retry or enter the cost manually.",
    unsupported:
      "This document cannot be posted through receipt capture (unsupported document, currency or multiple receipts).",
    invalid: "Check the required fields and confirm the net amount and date.",
    expired:
      "The result expired or its source was removed. Reopen the document to continue.",
    discard:
      "Discard this unaccepted receipt proposal and any unsaved changes?",
    confirm:
      "I checked the amount excluding tax, currency (EUR), date and category against the document.",
    duplicates: "Check for existing costs",
    checked:
      "I checked the possible duplicates, or acknowledge that checking was unavailable. Record this as a separate expense.",
    moreCandidates:
      "More matches exist. Refine the amount/date or inspect the company costs before continuing.",
    duplicateReason: "Why is this a separate expense?",
    exactDuplicate:
      "These file bytes already have a linked cost. No AI extraction was requested. Open that cost, or enter a separate expense manually with a reason.",
    duplicateHint:
      "Possible duplicates (including other projects). Different scans may not be detected.",
    noDuplicates:
      "No matching costs found. This is not a guarantee that the receipt is new.",
    unavailable:
      "Duplicate checking failed. Retry before continuing, or explicitly acknowledge it below.",
    attach: "Attach to this existing cost",
    attachConfirm:
      "Attach this receipt without changing the existing cost? Check any amount or date differences first.",
    derived: "Net amount calculated from printed gross minus printed tax.",
    mismatch:
      "Printed totals do not reconcile. Enter and verify the correct net amount.",
    missing: "Not found — enter and verify",
    source: "Document",
    details: "Cost details",
    refreshPreview: "Refresh preview",
    net: "Amount excluding tax (EUR)",
    gross: "Printed gross",
    tax: "Printed tax",
    evidence: "Suggested source excerpts",
    warning: "Check against document",
    hint: "JPEG, PNG, WebP or PDF · up to 10 MiB · PDF up to 5 pages. No HEIC, refunds or currency conversion.",
    deletion: "Deleting the receipt does not delete or void its linked cost.",
    saved:
      "Cost recorded. The receipt stays linked even if the cost is voided.",
    uploadAction: "Upload",
    pending:
      "Upload not finished. Retry with the same file or verify it from Documents.",
  },
  fr: {
    title: "Justificatif vers coût",
    competing:
      "Une autre action a déjà lié ce justificatif. Le coût existant est conservé ; votre saisie non enregistrée reste disponible ci-dessous.",
    unsaved: "Votre saisie non enregistrée",
    from: "Depuis un justificatif",
    read: "Lire le justificatif",
    owners: "Propriétaires uniquement",
    linked: "Coût enregistré",
    viewCost: "Voir le coût",
    viewReceipt: "Voir le justificatif",
    deleted: "Justificatif supprimé",
    voided: "Lié à un coût annulé",
    choose: "Choisir un document du chantier",
    upload: "Importer un justificatif",
    photo: "Prendre une photo",
    more: "Charger plus",
    cancel: "Fermer",
    retry: "Réessayer",
    save: "Enregistrer le coût",
    manual: "Saisir manuellement",
    analyze: "Analyser le justificatif",
    review: "Vérifier la proposition",
    loading: "Chargement…",
    running:
      "Lecture du justificatif… Vous pouvez fermer cette fenêtre et rouvrir le résultat plus tard.",
    privacy:
      "Ce justificatif est visible uniquement par les propriétaires. Un justificatif reste lié à un seul coût, même après annulation.",
    restrict:
      "Ce document est partagé avec les membres. Réservez son accès aux propriétaires pour continuer. Les téléchargements passés ne peuvent pas être rappelés ; les liens déjà émis peuvent fonctionner jusqu’à expiration.",
    restrictAction: "Réserver aux propriétaires et continuer",
    disclosure:
      "L’analyse transmet ce document au fournisseur d’IA configuré. Vérifiez chaque champ. Chaque nouvelle tentative utilise votre quota, même en cas d’échec. Le contenu extrait est conservé 30 jours ; les coûts enregistrés et les fichiers originaux ont une durée de conservation distincte.",
    disabled:
      "L’IA est indisponible ou désactivée pour cette entreprise. Vous pouvez saisir le coût manuellement.",
    remaining: "Analyses restantes",
    failed:
      "L’opération a échoué. Votre saisie est conservée. Réessayez ou saisissez le coût manuellement.",
    unsupported:
      "Ce document ne peut pas être enregistré par ce parcours (document, devise ou plusieurs justificatifs non pris en charge).",
    invalid:
      "Vérifiez les champs obligatoires et confirmez le montant hors taxes et la date.",
    expired:
      "Le résultat a expiré ou son document a été supprimé. Rouvrez le document pour continuer.",
    discard:
      "Abandonner cette proposition non acceptée et les modifications non enregistrées ?",
    confirm:
      "J’ai vérifié le montant hors taxes, la devise (EUR), la date et la catégorie sur le document.",
    duplicates: "Rechercher des coûts existants",
    checked:
      "J’ai vérifié les doublons possibles ou je reconnais l’indisponibilité de la vérification. Enregistrer une dépense distincte.",
    moreCandidates:
      "D’autres correspondances existent. Précisez le montant ou la date, ou consultez les coûts de l’entreprise avant de continuer.",
    duplicateReason: "Pourquoi s’agit-il d’une dépense distincte ?",
    exactDuplicate:
      "Ce fichier possède déjà un coût associé. Aucune extraction IA n’a été demandée. Ouvrez ce coût ou saisissez une dépense distincte avec un motif.",
    duplicateHint:
      "Doublons possibles (y compris sur d’autres chantiers). Des scans différents peuvent ne pas être détectés.",
    noDuplicates:
      "Aucun coût correspondant trouvé. Cela ne garantit pas que le justificatif est nouveau.",
    unavailable:
      "La recherche de doublons a échoué. Réessayez ou confirmez explicitement ci-dessous.",
    attach: "Joindre à ce coût existant",
    attachConfirm:
      "Joindre ce justificatif sans modifier le coût existant ? Vérifiez les différences de montant ou de date.",
    derived:
      "Montant hors taxes calculé à partir du total TTC moins les taxes imprimées.",
    mismatch:
      "Les totaux imprimés ne concordent pas. Saisissez et vérifiez le montant hors taxes correct.",
    missing: "Non trouvé — à saisir et vérifier",
    source: "Document",
    details: "Détails du coût",
    refreshPreview: "Actualiser l’aperçu",
    net: "Montant hors taxes (EUR)",
    gross: "Total TTC imprimé",
    tax: "Taxes imprimées",
    evidence: "Extraits proposés du document",
    warning: "À vérifier sur le document",
    hint: "JPEG, PNG, WebP ou PDF · 10 Mio maximum · PDF de 5 pages maximum. Pas de HEIC, remboursement ou conversion de devise.",
    deletion:
      "La suppression du justificatif ne supprime ni n’annule le coût associé.",
    saved:
      "Coût enregistré. Le justificatif reste lié même si le coût est annulé.",
    uploadAction: "Importer",
    pending:
      "Import inachevé. Réessayez avec le même fichier ou vérifiez-le dans Documents.",
  },
};
