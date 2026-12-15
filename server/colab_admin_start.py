"""Second link of the Colab cell: show this runtime's matching admin panel.

The first link must start the production runtime in the same notebook. The
actual panel and its admin_lib are loaded from the server's cloned revision,
not from a potentially different Drive checkout or a public network address.
"""

_los_launcher = globals().get('_los_prod_module')
if _los_launcher is None or not callable(getattr(_los_launcher, 'show_running_admin', None)):
    raise RuntimeError('Сначала запустите сервер в этой среде Colab, затем откройте админку.')
_los_launcher.show_running_admin(globals())
