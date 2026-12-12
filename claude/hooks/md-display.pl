#!/usr/bin/env perl
# MessageDisplay hook: terminals print <br> raw, so show it as " · " in table rows.
# Also frames a reply that has a TL;DR: heavy line around it, half-width line after the TL;DR
# and before Picks/Next, `---` as a quarter-width dotted line. Screen only; logs keep the raw text.
# Perl, not node: runs per streamed batch and node start-up is ~40 ms.
use strict; use warnings; use utf8;
use JSON::PP;
local $/;
my $in = <STDIN> // '';
my ($mid) = $in =~ /"message_id"\s*:\s*"([\w-]+)"/;
my $dir = ($ENV{TMPDIR} || '/tmp') . "/claudzilla-rules-$<";
my $sf = $mid && "$dir/md-$mid";
exit 0 unless $in =~ /<br|TL;DR|---|```|~~~/i || ($sf && -e $sf);
# Private per-user dir, as in rules-guard.mjs: tmp is shared, so a planted symlink or open dir would get our writes.
mkdir $dir, 0700; my @st = lstat $dir;
($dir, $sf) = ('', '') unless @st && -d _ && $st[4] == $< && !($st[2] & 077);
my $d = eval { decode_json($in) } or exit 0;
my $t = $d->{delta} // '';

# Per-message state across batches: o = frame open, c = closer drawn, f/t = in ``` / ~~~ fence, p = separator due after line end,
# e = nothing shown since that separator (Picks/Next then skip theirs, so two lines never stack).
my %s;
if ($sf && open my $fh, '<', $sf) { %s = map { $_ => 1 } split //, <$fh> // ''; }
# COLUMNS is the whole terminal; folio writes the chat's width, narrower while the margin docks.
# ` full` after it: folio draws the fullscreen turn line, which closes the frame instead of the heavy line.
my $cols = $ENV{COLUMNS} // 0;
my $full;
my ($sid) = ($d->{session_id} // '') =~ /^([\w-]+)$/;
if ($sid && $dir && open my $ch, '<', "$dir/cols-$sid") { my ($c, $f) = (<$ch> // '') =~ /^(\d+)( full)?/; $cols = $c if $c; $full = $f; }
my $w = $cols > 20 ? $cols - 4 : 76;
my ($heavy, $sep, $group) = ('━' x $w, '─' x int($w / 2), '┈' x int($w / 4));

my $o = '';
my ($opened, $closed, $groups) = (0, 0, 0);
# ponytail: each batch is read as starting a line, so a batch split mid-line can miss a marker (`**Next:**`) or misread `---`/fences;
# fence length is ignored and a setext `---` underline shows as a group line. Carry the partial line in state if misses show up.
for (split /^/m, $t) {
  if (/^\s*(```|~~~)/) { my $k = $1 eq '```' ? 'f' : 't'; $s{$k} = !$s{$k} if $s{$k} || !($s{f} || $s{t}); }
  elsif ($s{f} || $s{t}) { }
  elsif (/^\|/) { s{<br\s*/?>}{ · }gi; }
  elsif (/^\*\*TL;DR/ && $sf && !$s{o}) { $_ = "$heavy\n\n$_"; @s{qw(o p)} = (1, 1); $opened = 1; }
  elsif (/^\*\*(Picks|Next):\*\*/ && $s{o} && !$s{c}) { $_ = "\n$sep\n\n$_" unless $s{e}; $s{c} = 1; $closed = 1; }
  elsif (/^\s*-{3,}\s*$/) { $_ = "\n$group\n\n"; $groups++; }
  $s{e} = 0 if /\S/;
  if ($s{p} && /\n\z/) { $_ .= "\n$sep\n\n"; @s{qw(p e)} = (0, 1); }
  $o .= $_;
}
$o .= ($o =~ /\n\z/ ? "\n" : "\n\n") . "$heavy\n" if $d->{final} && $s{o} && !$full;

if ($sf) {
  my $keep = join '', grep { $s{$_} } qw(o c f t p e);
  if ($d->{final} || !$keep) { unlink $sf; }
  elsif (open my $fh, '>', $sf) { print $fh $keep; }
}
my $ended = $d->{final} && $s{o};
if ($opened || $closed || $ended) {
  eval {
    require(($0 =~ m{^(.*)/} ? $1 : '.') . '/trace.pl');
    trace_write({ session => $d->{session_id}, part => 'md-display', event => 'display.frame',
                  data => { message => $mid, opened => $opened, closed => $closed, final => $d->{final} ? 1 : 0, groups => $groups } });
  };
}
exit 0 if $o eq $t;
print encode_json({ hookSpecificOutput => { hookEventName => 'MessageDisplay', displayContent => $o } }), "\n";
